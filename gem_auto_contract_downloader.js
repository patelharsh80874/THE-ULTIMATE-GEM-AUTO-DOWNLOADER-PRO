const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const Tesseract = require('tesseract.js'); // For solving Captcha
const readline = require('readline');
const XLSX = require('xlsx-js-style'); // For styled Excel export

function saveStyledExcel(dataArray, filename) {
    try {
        // Remove captcha info from Excel output
        const cleanData = dataArray.map(({ captcha_file, captcha_text, ...rest }) => rest);
        const worksheet = XLSX.utils.json_to_sheet(cleanData);
        
        // Define column widths for better readability
        worksheet['!cols'] = [
            { wch: 25 }, // contract_no
            { wch: 25 }, // status
            { wch: 20 }, // org_type
            { wch: 35 }, // ministry
            { wch: 35 }, // department
            { wch: 35 }, // org_name
            { wch: 35 }, // office_zone
            { wch: 25 }, // buyer_designation
            { wch: 15 }, // buying_mode
            { wch: 20 }, // contract_date
            { wch: 15 }, // total
            { wch: 60 }, // products
            { wch: 100 }  // download_url
        ];

        // Apply styles to headers and data cells
        const range = XLSX.utils.decode_range(worksheet['!ref']);
        
        // 1. Style Header Row
        for (let C = range.s.c; C <= range.e.c; ++C) {
            const address = XLSX.utils.encode_cell({ r: 0, c: C });
            if (!worksheet[address]) continue;
            worksheet[address].s = {
                font: { bold: true, color: { rgb: "FFFFFF" } },
                fill: { fgColor: { rgb: "4F81BD" } },
                alignment: { horizontal: "center", vertical: "center", wrapText: true },
                border: { top: {style: "thin", color: {rgb: "000000"}}, bottom: {style: "thin", color: {rgb: "000000"}} }
            };
        }
        
        // 2. Wrap text for data rows
        for (let R = 1; R <= range.e.r; ++R) {
            for (let C = range.s.c; C <= range.e.c; ++C) {
                const address = XLSX.utils.encode_cell({ r: R, c: C });
                if (!worksheet[address]) continue;
                if (!worksheet[address].s) worksheet[address].s = {};
                worksheet[address].s.alignment = { wrapText: true, vertical: "top" };
            }
        }

        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Contracts");
        XLSX.writeFile(workbook, filename);
    } catch (err) {
        console.log(`Failed to update Excel file: ${err.message}`);
    }
}

(async () => {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  const downloadPDFs = await new Promise(resolve => {
    rl.question('\nDo you want to automatically download the actual PDFs? (Y/N): ', (answer) => {
      resolve(answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes');
    });
  });

  // Launch browser
  const browser = await chromium.launch({
    headless: false,
    channel: 'chrome' // Use installed Chrome
  });

  const page = await browser.newPage();

  // Create captcha folder
  const captchaFolder = path.join(process.cwd(), 'captchas');
  if (!fs.existsSync(captchaFolder)) {
    fs.mkdirSync(captchaFolder);
  }

  // Create PDF folder if requested
  const pdfFolder = path.join(process.cwd(), 'contract_pdfs');
  if (downloadPDFs && !fs.existsSync(pdfFolder)) {
    fs.mkdirSync(pdfFolder);
  }

  // Open GEM contracts page
  await page.goto('https://gem.gov.in/view_contracts', {
    waitUntil: 'networkidle'
  });

  console.log('\n========================================');
  console.log('STEP 1');
  console.log('1. Select filters manually');
  console.log('2. Fill first captcha manually');
  console.log('3. Click SEARCH manually');
  console.log('========================================\n');

  await new Promise(resolve => {
    rl.question('Press ENTER here in the console AFTER the contracts have loaded on the page...', () => {
      resolve();
    });
  });
  rl.close();

  await page.waitForTimeout(2000);
  
  console.log('\nInitializing OCR Engine (This saves a lot of time per contract)...');
  const worker = await Tesseract.createWorker('eng');
  
  const extractedData = [];
  const failedData = [];
  const processedContractNumbers = new Set();
  const contractLocator = page.locator('text=GEMC-');

  let processedCount = 0;
  let emptyScrollAttempts = 0;
  let consecutiveDuplicates = 0;

  console.log('\nStarting to process contracts on-the-fly...');

  while (true) {
    const currentTotal = await contractLocator.count();

    if (processedCount < currentTotal) {
      try {
        const contract = contractLocator.nth(processedCount);
        const contractNo = await contract.innerText();

        // Check for duplicates
        if (processedContractNumbers.has(contractNo)) {
             console.log(`Duplicate contract found: ${contractNo}. Skipping...`);
             processedCount++;
             consecutiveDuplicates++;
             if (consecutiveDuplicates >= 3) {
                 console.log('Multiple duplicates found in a row. Assuming end of data reached.');
                 break; // Exit the while loop safely
             }
             continue; // Skip processing this duplicate but move to the next
        }
        consecutiveDuplicates = 0; // Reset counter since we found a new unique contract
        processedContractNumbers.add(contractNo);

        console.log(`\n========================================`);
        console.log(`Processing Contract ${processedCount + 1} (out of ${currentTotal} currently loaded)`);
        console.log(`========================================`);
        console.log(`Opening: ${contractNo}`);

        await contract.scrollIntoViewIfNeeded();
        await page.waitForTimeout(500);

        console.log(`Extracting details for ${contractNo}...`);
        const contractDetails = await contract.evaluate((el) => {
            const container = el.closest('.border, .card, .row, tbody') || el.parentElement.parentElement;
            const text = container.innerText || '';
            
            const extract = (key) => {
                const regex = new RegExp(`${key}[:\\s]+([^\\n]+)`, 'i');
                const match = text.match(regex);
                return match ? match[1].trim() : '';
            };

            const details = {
                status: extract('Status of the Contract'),
                org_type: extract('Organization Type'),
                ministry: extract('Ministry'),
                department: extract('Department'),
                org_name: extract('Organization Name'),
                office_zone: extract('Office Zone'),
                buyer_designation: extract('Buyer Designation'),
                buying_mode: extract('Buying Mode'),
                contract_date: extract('Contract Date'),
                total: extract('Total'),
                products: ''
            };

            const productMatch = text.split(/Price|Ordered Quantity/i);
            if (productMatch.length > 1) {
                let productText = productMatch[productMatch.length - 1].split(/View Contract|Download/i)[0].trim();
                productText = productText.replace(/[\n\r]+/g, ' | ').replace(/\t+/g, ' - '); 
                details.products = productText;
            }
            return details;
        });

        let downloadUrl = '';
        let solvedText = '';
        let fileName = '';

        let maxAttempts = 20; // Retry up to 20 times to ensure tricky captchas are solved
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            if (attempt > 1) {
                console.log(`\n--- Retrying Captcha (Attempt ${attempt}/${maxAttempts}) ---`);
                await page.waitForTimeout(500);
            }

            // Remove Ask GeMMy chatbot or any interfering popups that block clicks
            await page.evaluate(() => {
                document.querySelectorAll('iframe, [id*="gemmy" i], [class*="gemmy" i], #ask-gemmy, .chatbot, .gemmy-chatbot').forEach(el => el.remove());
            });

            // Open popup
            await contract.click({ force: true });
            
            try {
                // Wait for the modal and image to be fully loaded
                await page.waitForSelector('#viewContractModel img', { state: 'visible', timeout: 8000 });
            } catch (e) {
                console.log('Timeout waiting for captcha image. It might not have loaded properly.');
            }

            // Find captcha image
            const images = page.locator('#viewContractModel img');
            const imageCount = await images.count();
            let captchaSrc = '';

            for (let j = 0; j < imageCount; j++) {
              const src = await images.nth(j).getAttribute('src');
              if (src && src.startsWith('data:image')) {
                captchaSrc = src;
                break;
              }
            }

            if (captchaSrc) {
              const base64Data = captchaSrc.split(',')[1];
              
              fileName = contractNo.replace(/[^a-zA-Z0-9]/g, '_') + `_att${attempt}.jpg`;
              const savePath = path.join(captchaFolder, fileName);
              fs.writeFileSync(savePath, Buffer.from(base64Data, 'base64'));
              
              console.log(`Captcha saved: ${fileName}`);

              console.log('Reading captcha text using OCR...');
              const { data: { text } } = await worker.recognize(savePath);
              solvedText = text.replace(/[^a-zA-Z0-9]/g, '').trim(); 
              console.log(`Detected Captcha Text: ${solvedText}`);

              const captchaInput = page.locator('#captcha_code, #captcha_math, input[name="captcha_math"], #viewContractModel input[type="text"]').first();
              if (await captchaInput.count() > 0) {
                  await captchaInput.fill(solvedText, { force: true });
                  console.log('Filled captcha input.');

                  const verifyBtn = page.locator('#viewContractModel button:has-text("Verify"), #viewContractModel button:has-text("Submit"), #verify_captcha').first();
                  if (await verifyBtn.count() > 0) {
                      await verifyBtn.click();
                      console.log('Clicked Verify button. Waiting for download link...');
                      
                      try {
                          await page.waitForSelector('#viewContractModel a:has-text("Download"), #viewContractModel a[href*="download"], a.download-document', { state: 'visible', timeout: 3500 });
                      } catch (e) { }

                      const downloadLink = page.locator('#viewContractModel a:has-text("Download"), #viewContractModel a[href*="download"], a.download-document').first();
                      if (await downloadLink.count() > 0) {
                          downloadUrl = await downloadLink.getAttribute('href');
                          console.log(`Found Download URL: ${downloadUrl}`);
                      } else {
                          console.log('Download link not found. Captcha might be incorrect.');
                      }
                  } else {
                      console.log('Verify button not found.');
                  }
              } else {
                  console.log('Captcha input field not found.');
              }
            } else {
              console.log('Captcha image not found');
            }

            // PROPERLY CLOSE MODAL BEFORE RETRYING/CONTINUING
            try {
              const closeBtn = page.locator('#viewContractModel button.close, #viewContractModel [data-dismiss="modal"]').first();
              if (await closeBtn.count() > 0) {
                  await closeBtn.click({ force: true });
              } else {
                  await page.keyboard.press('Escape');
              }
              
              await page.evaluate(() => {
                if (typeof $ !== 'undefined') {
                  $('#viewContractModel').modal('hide');
                }
              });
            } catch (e) {
              console.log('Error closing modal:', e.message);
            }

            console.log('Popup closed');
            await page.waitForTimeout(500);

            if (downloadUrl) {
                console.log(`Successfully retrieved download URL for ${contractNo}`);

                if (downloadPDFs) {
                    console.log(`Downloading PDF for ${contractNo}...`);
                    try {
                        const [download] = await Promise.all([
                            page.waitForEvent('download', { timeout: 20000 }),
                            page.evaluate((url) => {
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = '';
                                document.body.appendChild(a);
                                a.click();
                                document.body.removeChild(a);
                            }, downloadUrl)
                        ]);
                        const pdfPath = path.join(pdfFolder, `${contractNo.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`);
                        await download.saveAs(pdfPath);
                        console.log(`PDF saved successfully: ${pdfPath}`);
                    } catch (err) {
                        console.log(`Failed to download PDF for ${contractNo}: ${err.message}`);
                    }
                }
                break;
            }
        } // End of retry loop

        if (downloadUrl) {
            extractedData.push({
              contract_no: contractNo,
              ...contractDetails,
              captcha_file: fileName,
              captcha_text: solvedText,
              download_url: downloadUrl
            });
        } else {
            console.log(`\nFailed to extract URL for ${contractNo} after ${maxAttempts} attempts.\n`);
            failedData.push({
              contract_no: contractNo,
              ...contractDetails,
              reason: 'Captcha max attempts reached or URL not found'
            });
            fs.writeFileSync('failed_contracts.json', JSON.stringify(failedData, null, 2));
        }

        // Save JSON incrementally so no data is lost if script stops
        fs.writeFileSync(
          'contracts_captcha_data.json',
          JSON.stringify(extractedData, null, 2)
        );

        // Save Excel incrementally with styling
        if (extractedData.length > 0) {
            saveStyledExcel(extractedData, "Contracts_Data.xlsx");
        }

        processedCount++;
        emptyScrollAttempts = 0; // Reset scroll attempts

      } catch (err) {
        console.log(`ERROR processing contract ${processedCount + 1}: ${err.message}`);
        processedCount++; // Skip to next to prevent infinite loop on error
      }

    } else {
      // Processed all currently loaded, try to scroll
      console.log('\nProcessed all visible contracts. Scrolling to load more...');
      const previousHeight = await page.evaluate(() => document.body.scrollHeight);
      
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(2000);
      
      const loadingIndicators = page.locator('text=Loading..., .fa-spinner, .spinner');
      if (await loadingIndicators.count() > 0) {
         await page.waitForTimeout(3000);
      }
      
      const newHeight = await page.evaluate(() => document.body.scrollHeight);
      if (newHeight === previousHeight) {
        emptyScrollAttempts++;
        if (emptyScrollAttempts >= 3) {
          console.log('\nNo new contracts loaded after multiple scrolls. Finished processing all data.');
          break; // Exit while(true)
        }
      } else {
        emptyScrollAttempts = 0;
      }
    }
  } // End while(true)

  // Save JSON
  fs.writeFileSync(
    'contracts_captcha_data.json',
    JSON.stringify(extractedData, null, 2)
  );

  // Save Failed JSON if any
  if (failedData.length > 0) {
      fs.writeFileSync('failed_contracts.json', JSON.stringify(failedData, null, 2));
  }

  // Create Styled Excel
  if (extractedData.length > 0) {
      console.log('\nGenerating Final Styled Excel file...');
      saveStyledExcel(extractedData, "Contracts_Data.xlsx");
      console.log('Excel file saved successfully as Contracts_Data.xlsx');
  }

  await worker.terminate();

  console.log('\n========================================');
  console.log('DONE');
  console.log('Captcha images saved in /captchas');
  console.log('JSON file created');
  console.log('========================================');

})();