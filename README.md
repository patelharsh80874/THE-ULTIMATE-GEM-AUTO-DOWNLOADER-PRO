<div align="center">
  <img src="gem_extension/icon128.png" alt="GeM Auto Downloader Pro Logo" width="128" height="128">
  <h1>GeM Auto Downloader Pro 🚀</h1>
  <p>A powerful, fully-automated Chrome Extension and Node.js script designed to extract contract data, solve captchas using local AI (OCR), and download PDFs directly from the Government e-Marketplace (GeM).</p>
  <p>Created by <a href="https://patelharsh.in"><b>HARSH PATEL</b></a></p>
</div>




https://github.com/user-attachments/assets/22870899-11fb-416b-9774-71187a17c21d



---

## 🌟 Key Features

- **🤖 100% Automated Extraction:** Automatically scrolls, identifies contracts, skips duplicates, and processes them sequentially.
- **👁️ Local AI Captcha Solving:** Built-in offline `Tesseract.js` OCR engine to solve Captchas locally without any external APIs.
- **⚡ Fast Retry Mechanism:** Instantly detects incorrect captchas via DOM observation and retries automatically without wasting time.
- **📄 Auto-Download PDFs:** Automatically downloads the official contract PDF files directly to your machine.
- **📊 Styled Excel Export:** Saves all extracted data (Contract No, Organization, Status, Total Value, etc.) into a beautifully formatted `.xlsx` sheet.
- **📈 Real-Time Dashboard:** A sleek UI popup that tracks Total Contracts, Success, Failures, and Elapsed Time.
- **🛡️ 100% Privacy Focused:** Everything runs locally on your machine. No data or contract details are sent to any external servers.

---

## 💻 Technologies Used

This project leverages modern web technologies to bypass restrictions and automate tasks efficiently:

*   **Chrome Extension (Manifest V3):** The core architecture providing a secure, isolated environment for the automation.
*   **Offscreen Documents API:** Used to securely load and run the heavy Tesseract.js OCR WebAssembly module without freezing the main page.
*   **Tesseract.js (WASM):** For offline, highly accurate Optical Character Recognition (OCR) to read captchas.
*   **SheetJS (xlsx-js-style):** Used to generate and format complex Excel spreadsheets directly in the browser.
*   **Playwright (Node.js version):** For headless browser automation in the command-line version of the tool.

---

## 🛠️ Installation & Usage (Chrome Extension - Recommended)

The Chrome extension is the easiest and most powerful way to use this tool.

### 1. Installation
1. Download or clone this repository.
2. Open Google Chrome and go to `chrome://extensions/`
3. Turn **ON** the **Developer mode** toggle in the top-right corner.
4. Click the **Load unpacked** button and select the `gem_extension` folder from this repository.
5. Pin the extension to your Chrome toolbar for easy access.

### 2. How to Use
1. Open the [GeM Contracts Page](https://gem.gov.in/view_contracts) in Chrome.
2. Manually apply your preferred **Filters** (Dates, Buyer/Seller, Status, etc.).
3. **Solve the very first captcha manually** and click "Search" so the page loads the initial list.
4. Click the **GeM Auto Downloader Pro** extension icon in your toolbar.
5. Hit **▶ Start** and watch the magic happen! The extension will automatically open contracts, solve their captchas, download the PDFs, and track progress.
6. Once finished (or if you click **⏹ Stop & Save**), a formatted Excel file will automatically download.

---

## ⚙️ Installation & Usage (Node.js Script)

A Playwright-based script is also included for developers who prefer running the bot from the command line.

**Prerequisites:**
- Node.js (v16+) installed

**Setup:**
```bash
# Install required dependencies
npm install
```

**Running the Bot:**
```bash
node gem_auto_contract_downloader.js
```
The script will launch a visible Chromium browser. Apply your filters, solve the first captcha, and press `ENTER` in your terminal. The script will take over from there.

---

## ⚠️ Disclaimer
This tool was built strictly for **educational and automation purposes**. Please ensure your automated scraping adheres to GeM's terms of service and usage policies. The creator is not responsible for any misuse of this tool.

---
