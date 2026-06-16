# GeM Auto Downloader Pro 🚀

A powerful, automated tool designed to extract contract data, solve captchas using AI (OCR), and download PDFs directly from the Government e-Marketplace (GeM) view_contracts page.

Created by **HARSH PATEL**

## 🌟 Features
- **100% Automated Extraction**: Automatically scrolls, fetches contracts, and handles duplicates.
- **AI Captcha Solving**: Built-in offline Tesseract.js OCR engine to solve Captchas locally.
- **Fast Retry Mechanism**: Instantly detects incorrect captchas and retries without wasting time.
- **Auto-Download PDFs**: Automatically downloads the contract PDF files.
- **Styled Excel Export**: Saves all extracted data (Contract No, Organization, Status, Total Value, etc.) into a beautifully formatted Excel sheet.

---

## 🛠️ Two Ways to Use

This project includes both a standalone Node.js script and a fully functional Chrome Extension. Choose whichever fits your workflow better!

### Option 1: Chrome Extension (Recommended)
A completely offline Chrome Extension that runs directly in your browser.

**Installation:**
1. Open Chrome and go to `chrome://extensions/`
2. Turn ON **Developer mode** (top-right corner).
3. Click **Load unpacked** and select the `gem_extension` folder from this repository.
4. Pin the extension to your toolbar.

**How to Use:**
1. Open [GeM Contracts Page](https://gem.gov.in/view_contracts).
2. Manually apply your preferred filters (Dates, Status) and solve the first captcha to load the page.
3. Click the extension icon and hit **▶ Start**.
4. The extension will automatically process contracts, show live stats, and download PDFs!
5. Click **Stop & Save** when you are done to get your formatted Excel file.

### Option 2: Node.js Automated Script
A Playwright-based script for developers who want to run the bot from the command line.

**Prerequisites:**
- Node.js installed

**Installation:**
```bash
npm install
```

**How to Use:**
```bash
node gem_auto_contract_downloader.js
```
The script will open a Chromium browser. Apply your filters, solve the first captcha, and press `ENTER` in your terminal. The script takes over and does the rest!

---

## 🔒 Privacy & Security
This tool runs **100% locally**. The models and logic run entirely on your own machine. No data or contract details are sent to any external servers.

## 📄 Disclaimer
This tool is built for educational and automation purposes.

---
*Developed with ❤️ by HARSH PATEL*
