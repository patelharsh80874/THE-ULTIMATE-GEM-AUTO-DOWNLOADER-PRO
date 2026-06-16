const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');
const downloadPdfCheck = document.getElementById('downloadPdfCheck');
const consoleOutput = document.getElementById('consoleOutput');
const totalContracts = document.getElementById('totalContracts');
const doneContracts = document.getElementById('doneContracts');
const failedContracts = document.getElementById('failedContracts');
const elapsedTime = document.getElementById('elapsedTime');
const progressBar = document.getElementById('progressBar');
const currentContract = document.getElementById('currentContract');
const pulseDot = document.getElementById('pulseDot');
const instructionsBox = document.getElementById('instructionsBox');

// Restore state from storage
chrome.storage.local.get(['isRunning', 'stats', 'logs'], (data) => {
    if (data.isRunning) {
        // Only load old stats/logs if extraction is currently active
        startBtn.disabled = true;
        stopBtn.disabled = false;
        pulseDot.classList.add('active');
        instructionsBox.style.display = 'none';
        
        if (data.stats) {
            updateStats(data.stats);
        }
        if (data.logs && data.logs.length > 0) {
            // Show last 30 logs
            data.logs.slice(-30).forEach(log => addLogEntry(log.msg, log.type));
        }
    } else {
        // If not running, clear old storage so next time it's clean
        chrome.storage.local.remove(['stats', 'logs']);
    }
});

startBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (!tab.url || !tab.url.includes('gem.gov.in')) {
        addLogEntry('ERROR: Open the GeM contracts page first!', 'err');
        return;
    }

    startBtn.disabled = true;
    stopBtn.disabled = false;
    downloadPdfCheck.disabled = true;
    pulseDot.classList.add('active');
    instructionsBox.style.display = 'none';
    currentContract.innerText = 'Initializing...';
    
    const downloadPdfs = downloadPdfCheck.checked;
    
    chrome.storage.local.set({ isRunning: true, stats: null, logs: [], downloadPdfs });

    try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['libs/xlsx.full.min.js'] });
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
        chrome.tabs.sendMessage(tab.id, { action: 'start', downloadPdfs });
        addLogEntry('Scripts injected. Starting extraction...', 'count');
    } catch (e) {
        addLogEntry(`Injection error: ${e.message}`, 'err');
        startBtn.disabled = false;
        stopBtn.disabled = true;
        pulseDot.classList.remove('active');
    }
});

stopBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    chrome.tabs.sendMessage(tab.id, { action: 'stop' });
    stopBtn.disabled = true;
    instructionsBox.style.display = 'block';
    addLogEntry('Stopping & saving...', 'warn');
    chrome.storage.local.set({ isRunning: false });
});

function updateStats(stats) {
    if (!stats) return;
    totalContracts.innerText = stats.total || 0;
    doneContracts.innerText = stats.success || 0;
    failedContracts.innerText = stats.failed || 0;
    elapsedTime.innerText = stats.time || '0:00';
    currentContract.innerText = stats.current || 'Waiting...';
    
    const total = stats.total || 0;
    const processed = (stats.success || 0) + (stats.failed || 0);
    const pct = total > 0 ? Math.round((processed / total) * 100) : 0;
    progressBar.style.width = pct + '%';
}

// Listen for messages from content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'stats_update') {
        updateStats(message.stats);
        chrome.storage.local.set({ stats: message.stats });
    }
    if (message.type === 'log') {
        addLogEntry(message.msg, message.logType || 'info');
        // Save log to storage (keep last 50)
        chrome.storage.local.get(['logs'], (data) => {
            const logs = data.logs || [];
            logs.push({ msg: message.msg, type: message.logType || 'info' });
            if (logs.length > 50) logs.splice(0, logs.length - 50);
            chrome.storage.local.set({ logs });
        });
    }
    if (message.type === 'extraction_done') {
        startBtn.disabled = false;
        stopBtn.disabled = true;
        downloadPdfCheck.disabled = false;
        pulseDot.classList.remove('active');
        instructionsBox.style.display = 'block';
        currentContract.innerText = 'Finished!';
        chrome.storage.local.set({ isRunning: false });
    }
});

function addLogEntry(msg, type) {
    const div = document.createElement('div');
    div.className = type || 'info';
    div.innerText = `[${new Date().toLocaleTimeString()}] ${msg}`;
    consoleOutput.appendChild(div);
    consoleOutput.scrollTop = consoleOutput.scrollHeight;
}
