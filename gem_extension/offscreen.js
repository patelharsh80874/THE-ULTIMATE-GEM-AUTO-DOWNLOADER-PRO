// offscreen.js - Runs Tesseract.js OCR in the offscreen document
// This is necessary because content scripts cannot create Web Workers (CSP blocks it).

let tesseractWorker = null;

async function initWorker() {
    if (tesseractWorker) return;
    console.log('[Offscreen] Initializing Tesseract worker...');
    tesseractWorker = await Tesseract.createWorker('eng', 1, {
        workerPath: chrome.runtime.getURL('libs/worker.min.js'),
        corePath: chrome.runtime.getURL('libs/tesseract-core.wasm.js'),
        langPath: chrome.runtime.getURL('libs/lang-data/'),
        workerBlobURL: false,
        gzip: false
    });
    console.log('[Offscreen] Tesseract worker ready.');
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'RUN_OCR') {
        (async () => {
            try {
                await initWorker();
                const { data: { text } } = await tesseractWorker.recognize(message.imageDataURL);
                const cleanText = text.replace(/[^a-zA-Z0-9]/g, '').trim();
                console.log('[Offscreen] OCR result:', cleanText);
                chrome.runtime.sendMessage({ 
                    type: 'OCR_RESULT', 
                    text: cleanText, 
                    requestId: message.requestId 
                });
            } catch (err) {
                console.error('[Offscreen] OCR error:', err);
                chrome.runtime.sendMessage({ 
                    type: 'OCR_RESULT', 
                    text: '', 
                    error: err.message,
                    requestId: message.requestId 
                });
            }
        })();
        return true; // Keep channel open
    }
});
