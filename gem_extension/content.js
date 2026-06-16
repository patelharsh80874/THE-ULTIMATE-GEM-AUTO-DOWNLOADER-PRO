// content.js - Main extraction logic that runs directly on the GeM page.
// This replaces ALL Playwright functionality with native DOM operations.

(() => {
    // Guard: prevent double-injection
    if (window.__gemExtractorRunning) return;

    let isRunning = false;
    let extractedData = [];
    let failedData = [];
    let processedContractNumbers = new Set();
    let processedCount = 0;
    let emptyScrollAttempts = 0;
    let consecutiveDuplicates = 0;
    let downloadPdfs = true;
    let ocrRequestId = 0;
    let pendingOCRResolve = null;

    const sleep = (ms) => new Promise(r => setTimeout(r, ms));

    // ========== REACT-SAFE INPUT FILL ==========
    // This is THE critical fix. React uses its own internal value setter.
    // Setting input.value directly does NOT update React state.
    // We must use the native HTMLInputElement setter and dispatch proper events.
    function fillReactInput(element, value) {
        const nativeSetter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype, 'value'
        ).set;
        nativeSetter.call(element, value);
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // ========== NATIVE CLICK (CSP BYPASS) ==========
    // In Manifest V3, calling .click() on an element with href="javascript:..." 
    // from a content script violates the extension's strict CSP.
    // We inject a tiny script into the MAIN world to click the element safely.
    function nativeClick(element) {
        if (!element) return;
        const uniqueId = 'gem-click-' + Date.now() + '-' + Math.floor(Math.random() * 10000);
        const originalId = element.id;
        element.id = uniqueId;

        const script = document.createElement('script');
        script.textContent = `
            (function() {
                var el = document.getElementById('${uniqueId}');
                if (el) {
                    el.click();
                    ${originalId ? `el.id = "${originalId}";` : `el.removeAttribute("id");`}
                }
            })();
        `;
        (document.head || document.documentElement).appendChild(script);
        script.remove();
    }

    // ========== SEND LOG TO POPUP ==========
    function sendLog(msg, logType) {
        try {
            chrome.runtime.sendMessage({ type: 'log', msg, logType: logType || 'info' });
        } catch(e) { /* popup might be closed */ }
    }

    function sendStats(currentContractNo, totalOnPage) {
        try {
            const elapsed = Math.round((Date.now() - window.__gemStartTime) / 1000);
            const mins = Math.floor(elapsed / 60);
            const secs = elapsed % 60 < 10 ? '0' + (elapsed % 60) : (elapsed % 60);
            
            const stats = {
                total: totalOnPage,
                success: extractedData.length,
                failed: failedData.length,
                time: `${mins}:${secs}`,
                current: currentContractNo
            };
            chrome.runtime.sendMessage({ type: 'stats_update', stats });
        } catch(e) {}
    }

    // ========== SOLVE CAPTCHA VIA OFFSCREEN DOCUMENT ==========
    function solveCaptcha(imageDataURL) {
        return new Promise((resolve) => {
            ocrRequestId++;
            const myId = ocrRequestId;
            pendingOCRResolve = { id: myId, resolve };
            chrome.runtime.sendMessage({
                type: 'SOLVE_CAPTCHA',
                imageDataURL: imageDataURL,
                requestId: myId
            });
            // Safety timeout: if OCR doesn't respond in 15s, resolve with empty
            setTimeout(() => {
                if (pendingOCRResolve && pendingOCRResolve.id === myId) {
                    pendingOCRResolve = null;
                    resolve('');
                }
            }, 15000);
        });
    }

    // ========== LISTEN FOR OCR RESULTS ==========
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message.type === 'OCR_RESULT' && pendingOCRResolve && message.requestId === pendingOCRResolve.id) {
            pendingOCRResolve.resolve(message.text || '');
            pendingOCRResolve = null;
        }
        if (message.action === 'start') {
            if (!isRunning) {
                downloadPdfs = message.downloadPdfs;
                startExtraction();
            }
        }
        if (message.action === 'stop') {
            isRunning = false;
        }
    });

    // ========== EXTRACT CONTRACT DETAILS FROM DOM ==========
    function extractDetails(contractElement) {
        const container = contractElement.closest('.border, .card, .row, tbody') 
                       || contractElement.parentElement.parentElement;
        const text = container ? container.innerText : '';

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
    }

    // ========== FIND ALL GEMC CONTRACT ELEMENTS ==========
    function findContractElements() {
        const allElements = document.querySelectorAll('a, span, div, td');
        const contracts = [];
        allElements.forEach(el => {
            const txt = el.innerText ? el.innerText.trim() : '';
            if (txt.startsWith('GEMC-') && el.children.length === 0) {
                contracts.push(el);
            }
        });
        return contracts;
    }

    // ========== CLOSE MODAL PROPERLY ==========
    async function closeModal() {
        try {
            const closeBtn = document.querySelector('#viewContractModel button.close, #viewContractModel [data-dismiss="modal"]');
            if (closeBtn) {
                nativeClick(closeBtn);
            } else {
                // Try pressing Escape
                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
            }
            // Also try jQuery modal hide (GeM uses Bootstrap+jQuery)
            try {
                if (typeof $ !== 'undefined') {
                    $('#viewContractModel').modal('hide');
                }
            } catch(e) {}
        } catch(e) {}
        await sleep(500);
    }

    // ========== REMOVE CHATBOT OVERLAY ==========
    function removeChatbot() {
        document.querySelectorAll('iframe, [id*="gemmy" i], [class*="gemmy" i], #ask-gemmy, .chatbot, .gemmy-chatbot').forEach(el => el.remove());
    }

    // ========== SAVE EXCEL FILE ==========
    function saveExcel() {
        if (extractedData.length === 0 || typeof XLSX === 'undefined') {
            sendLog('No data to save.', 'warn');
            return;
        }
        try {
            // Remove captcha fields from Excel
            const cleanData = extractedData.map(({ captcha_file, captcha_text, ...rest }) => rest);
            const worksheet = XLSX.utils.json_to_sheet(cleanData);

            worksheet['!cols'] = [
                { wch: 25 }, { wch: 25 }, { wch: 20 }, { wch: 35 }, { wch: 35 },
                { wch: 35 }, { wch: 35 }, { wch: 25 }, { wch: 15 }, { wch: 20 },
                { wch: 15 }, { wch: 60 }, { wch: 100 }
            ];

            const range = XLSX.utils.decode_range(worksheet['!ref']);
            // Style headers
            for (let C = range.s.c; C <= range.e.c; ++C) {
                const addr = XLSX.utils.encode_cell({ r: 0, c: C });
                if (!worksheet[addr]) continue;
                worksheet[addr].s = {
                    font: { bold: true, color: { rgb: "FFFFFF" } },
                    fill: { fgColor: { rgb: "4F81BD" } },
                    alignment: { horizontal: "center", vertical: "center", wrapText: true },
                    border: { top: {style:"thin",color:{rgb:"000000"}}, bottom: {style:"thin",color:{rgb:"000000"}} }
                };
            }
            // Wrap data rows
            for (let R = 1; R <= range.e.r; ++R) {
                for (let C = range.s.c; C <= range.e.c; ++C) {
                    const addr = XLSX.utils.encode_cell({ r: R, c: C });
                    if (!worksheet[addr]) continue;
                    if (!worksheet[addr].s) worksheet[addr].s = {};
                    worksheet[addr].s.alignment = { wrapText: true, vertical: "top" };
                }
            }

            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, "Contracts");
            XLSX.writeFile(workbook, "Contracts_Data.xlsx");
            sendLog('Excel file saved: Contracts_Data.xlsx', 'count');
        } catch(e) {
            sendLog(`Excel save error: ${e.message}`, 'err');
        }
    }

    // ========== MAIN EXTRACTION LOOP ==========
    async function startExtraction() {
        if (isRunning) return;
        isRunning = true;
        window.__gemExtractorRunning = true;
        extractedData = [];
        failedData = [];
        processedContractNumbers = new Set();
        processedCount = 0;
        emptyScrollAttempts = 0;
        consecutiveDuplicates = 0;
        window.__gemStartTime = Date.now();
        let totalOnPage = document.querySelectorAll('a, span, div, td').length; // Initial estimate

        sendLog('Extraction started. Monitoring for contracts...', 'count');

        while (isRunning) {
            const contracts = findContractElements();

            if (processedCount < contracts.length) {
                const contractEl = contracts[processedCount];
                const contractNo = contractEl.innerText.trim();

                // Duplicate check
                if (processedContractNumbers.has(contractNo)) {
                    processedCount++;
                    consecutiveDuplicates++;
                    sendLog(`Duplicate: ${contractNo}. Skipping.`, 'warn');
                    if (consecutiveDuplicates >= 3) {
                        sendLog('Multiple duplicates found. All data loaded.', 'count');
                        break;
                    }
                    continue;
                }
                consecutiveDuplicates = 0;
                processedContractNumbers.add(contractNo);

                sendLog(`Processing: ${contractNo}`, 'info');
                sendStats(contractNo, contracts.length);

                try {
                    totalOnPage = contracts.length; // Update total
                    // Scroll to contract
                    contractEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    await sleep(300); // Faster scroll wait

                    // Extract text details
                    const contractDetails = extractDetails(contractEl);

                    let downloadUrl = '';
                    let solvedText = '';
                    const maxAttempts = 15; // Reduced to 15 to fail faster if stuck

                    for (let attempt = 1; attempt <= maxAttempts && isRunning; attempt++) {
                        if (attempt > 1) {
                            sendLog(`Retrying captcha (${attempt}/${maxAttempts})...`, 'warn');
                            await sleep(200); // Faster retry wait
                        }

                        // Remove chatbot overlays
                        removeChatbot();

                        // Click contract to open modal safely without triggering CSP violation
                        nativeClick(contractEl);

                        // Wait for captcha image to appear in modal
                        let captchaSrc = '';
                        for (let w = 0; w < 30; w++) { // wait up to 4.5s
                            const imgs = document.querySelectorAll('#viewContractModel img');
                            for (const img of imgs) {
                                if (img.src && img.src.startsWith('data:image') && img.src.length > 100) {
                                    captchaSrc = img.src;
                                    break;
                                }
                            }
                            if (captchaSrc) break;
                            await sleep(150); // Check more frequently
                        }

                        if (!captchaSrc) {
                            sendLog('Captcha image not found. Retrying...', 'warn');
                            await closeModal();
                            continue;
                        }

                        // Send captcha to offscreen document for OCR
                        sendLog(`Solving captcha (attempt ${attempt})...`, 'info');
                        solvedText = await solveCaptcha(captchaSrc);

                        if (!solvedText) {
                            sendLog('OCR returned empty. Retrying...', 'warn');
                            await closeModal();
                            continue;
                        }

                        sendLog(`Captcha solved: ${solvedText}`, 'info');

                        // Find and fill the captcha input using React-safe method
                        const captchaInput = document.querySelector(
                            '#captcha_code, #captcha_math, input[name="captcha_math"], #viewContractModel input[type="text"]'
                        );

                        if (captchaInput) {
                            // Focus and clear the input first
                            captchaInput.focus();
                            fillReactInput(captchaInput, ''); // Clear
                            await sleep(50); // Tiny pause
                            
                            // Use the React-safe fill method
                            fillReactInput(captchaInput, solvedText);
                            sendLog('Filled captcha input.', 'info');

                            // Find and click Verify button
                            const allButtons = document.querySelectorAll('#viewContractModel button, #verify_captcha');
                            let verifyBtn = null;
                            for (const btn of allButtons) {
                                if (btn.innerText && (btn.innerText.includes('Verify') || btn.innerText.includes('Submit'))) {
                                    verifyBtn = btn;
                                    break;
                                }
                            }

                            if (verifyBtn) {
                                nativeClick(verifyBtn);
                                sendLog('Clicked Verify. Waiting for download link...', 'info');

                                // Wait for download link to appear
                                let downloadLink = null;
                                for (let w = 0; w < 15; w++) { // wait up to 3s (faster)
                                    // 1. Check for immediate captcha error message (Fast Fail)
                                    const errorElements = document.querySelectorAll('#viewContractModel span, #viewContractModel p, #viewContractModel div');
                                    let hasError = false;
                                    for (const el of errorElements) {
                                        if (el.innerText && el.innerText.includes('Please enter correct Confirmation Code') && el.offsetParent !== null) {
                                            hasError = true;
                                            break;
                                        }
                                    }
                                    if (hasError) {
                                        sendLog('Detected incorrect captcha message. Fast retrying...', 'warn');
                                        break; // Break wait loop immediately!
                                    }

                                    // 2. Check for download link
                                    const links = document.querySelectorAll('#viewContractModel a, a.download-document');
                                    for (const a of links) {
                                        if ((a.innerText && a.innerText.includes('Download')) || 
                                            (a.href && a.href.includes('download'))) {
                                            downloadLink = a;
                                            break;
                                        }
                                    }
                                    if (downloadLink) break;
                                    await sleep(200);
                                }

                                if (downloadLink) {
                                    downloadUrl = downloadLink.href;
                                    sendLog(`Download URL found!`, 'count');

                                    // Download PDF if enabled
                                    if (downloadPdfs && downloadUrl) {
                                        const pdfFilename = contractNo.replace(/[^a-zA-Z0-9]/g, '_') + '.pdf';
                                        chrome.runtime.sendMessage({
                                            type: 'DOWNLOAD_PDF',
                                            url: downloadUrl,
                                            filename: pdfFilename
                                        });
                                        sendLog(`PDF download started: ${pdfFilename}`, 'count');
                                    }

                                    await closeModal();
                                    break; // SUCCESS - exit retry loop
                                } else {
                                    sendLog('Download link not found. Captcha may be wrong.', 'warn');
                                }
                            } else {
                                sendLog('Verify button not found.', 'warn');
                            }
                        } else {
                            sendLog('Captcha input field not found.', 'err');
                        }

                        // Close modal before retrying
                        await closeModal();

                    } // End retry loop

                    // Save result
                    if (downloadUrl) {
                        extractedData.push({
                            contract_no: contractNo,
                            ...contractDetails,
                            download_url: downloadUrl
                        });
                    } else {
                        sendLog(`FAILED after ${maxAttempts} attempts: ${contractNo}`, 'err');
                        failedData.push({
                            contract_no: contractNo,
                            ...contractDetails,
                            reason: 'Captcha max attempts or URL not found'
                        });
                    }

                    // Close modal (safety)
                    await closeModal();

                    // Backup data to localStorage (no download triggered)
                    try {
                        localStorage.setItem('gem_extracted_data', JSON.stringify(extractedData));
                        localStorage.setItem('gem_failed_data', JSON.stringify(failedData));
                    } catch(e) {}

                    processedCount++;
                    emptyScrollAttempts = 0;
                    sendStats(contractNo, totalOnPage);

                } catch (err) {
                    sendLog(`Error on ${contractNo}: ${err.message}`, 'err');
                    await closeModal();
                    processedCount++;
                    sendStats(contractNo, totalOnPage);
                }

            } else {
                // All visible contracts processed, scroll to load more
                sendLog('Scrolling to load more...', 'info');
                const previousHeight = document.body.scrollHeight;
                window.scrollTo(0, document.body.scrollHeight);
                await sleep(2000);

                // Check for loading indicators
                const spinners = document.querySelectorAll('.fa-spinner, .spinner');
                if (spinners.length > 0) {
                    await sleep(3000);
                }

                const newHeight = document.body.scrollHeight;
                if (newHeight === previousHeight) {
                    emptyScrollAttempts++;
                    if (emptyScrollAttempts >= 3) {
                        sendLog('No more contracts. Finished!', 'count');
                        break;
                    }
                } else {
                    emptyScrollAttempts = 0;
                }
            }
        } // End while

        // ========== FINAL SAVE (ONLY ONCE) ==========
        isRunning = false;
        window.__gemExtractorRunning = false;
        sendStats('Finished', totalOnPage);

        const totalTime = Math.round((Date.now() - window.__gemStartTime) / 1000);
        const totalMins = Math.floor(totalTime / 60);
        const totalSecs = totalTime % 60;

        if (extractedData.length > 0) {
            sendLog(`Generating Excel with ${extractedData.length} contracts...`, 'count');
            saveExcel();
            sendLog(`✅ DONE! Extracted: ${extractedData.length} | Failed: ${failedData.length} | Time: ${totalMins}m ${totalSecs}s`, 'count');
        } else {
            sendLog('No contracts were successfully extracted.', 'warn');
        }

        if (failedData.length > 0) {
            sendLog(`Saving ${failedData.length} failed contracts...`, 'err');
            try {
                const blob = new Blob([JSON.stringify(failedData, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'failed_contracts.json';
                a.click();
                URL.revokeObjectURL(url);
            } catch(e) {}
        }

        // Clean up localStorage backup
        try {
            localStorage.removeItem('gem_extracted_data');
            localStorage.removeItem('gem_failed_data');
        } catch(e) {}

        try {
            chrome.runtime.sendMessage({ type: 'extraction_done' });
        } catch(e) {}
    }

})();
