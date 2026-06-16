// background.js - Service Worker
// Handles: 1) Offscreen document management for OCR  2) PDF downloads via chrome.downloads

// ========== OFFSCREEN DOCUMENT MANAGEMENT ==========
let offscreenCreating = null;

async function ensureOffscreenDocument() {
    const existingContexts = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT']
    });
    if (existingContexts.length > 0) return; // Already exists

    if (offscreenCreating) {
        await offscreenCreating;
    } else {
        offscreenCreating = chrome.offscreen.createDocument({
            url: 'offscreen.html',
            reasons: ['DOM_SCRAPING'],
            justification: 'Run Tesseract.js OCR to solve captchas'
        });
        await offscreenCreating;
        offscreenCreating = null;
    }
}

// ========== MESSAGE HANDLER ==========
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    
    // 1. OCR Request from content script
    if (message.type === 'SOLVE_CAPTCHA') {
        (async () => {
            await ensureOffscreenDocument();
            // Forward to offscreen document
            chrome.runtime.sendMessage({
                type: 'RUN_OCR',
                imageDataURL: message.imageDataURL,
                requestId: message.requestId
            });
        })();
        return true;
    }

    // 2. OCR Result from offscreen document - forward to content script
    if (message.type === 'OCR_RESULT') {
        // Forward to all tabs running on gem.gov.in
        chrome.tabs.query({ url: '*://gem.gov.in/*' }, (tabs) => {
            tabs.forEach(tab => {
                chrome.tabs.sendMessage(tab.id, {
                    type: 'OCR_RESULT',
                    text: message.text,
                    error: message.error,
                    requestId: message.requestId
                });
            });
        });
        return true;
    }

    // 3. PDF Download request from content script
    if (message.type === 'DOWNLOAD_PDF') {
        chrome.downloads.download({
            url: message.url,
            filename: `GeM_PDFs/${message.filename}`,
            conflictAction: 'overwrite'
        }, (downloadId) => {
            if (chrome.runtime.lastError) {
                console.error('Download error:', chrome.runtime.lastError.message);
            }
        });
        return true;
    }

    // 4. Status/log forwarding (popup needs to hear these too)
    // These messages from content script are already receivable by popup via chrome.runtime.onMessage
});
