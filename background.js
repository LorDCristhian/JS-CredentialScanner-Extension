// Background Service Worker - Manejo de estado global del escaneo

console.log('[JS-CredentialScanner] Background service worker iniciado');

// Listener para la instalación de la extensión
chrome.runtime.onInstalled.addListener(() => {
    console.log('[JS-CredentialScanner] Extensión instalada correctamente');

    // Inicializar storage con configuración por defecto
    chrome.storage.local.set({
        settings: {
            scanningActive: false,
            ignoreCrossDomain: true,
            notifyOnFindings: true,
            severityFilter: 'all'
        },
        scanHistory: []
    });
});

// Listener para mensajes desde content scripts o popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'scanUpdate') {
        // Actualización de escaneo desde content script
        // DEPRECATED: Content script now sends 'pageScanResults'
        console.log('[JS-CredentialScanner] Legacy scanUpdate received');
        sendResponse({ status: 'received' });
        return true;
    }

    if (request.action === 'pageScanResults') {
        handlePageScanResults(request.data, sender);
        sendResponse({ status: 'processed' });
        return true;
    }

    if (request.action === 'startScanning') {
        // Check if a scan is already active
        chrome.storage.local.get(['scanningActive', 'lastScan'], (existingData) => {
            // Block if a scan is truly active (scanningActive AND isScanning flags are true)
            if (existingData.scanningActive && existingData.lastScan && existingData.lastScan.isScanning) {
                console.log('[JS-CredentialScanner] Scan already active, ignoring new start request');
                sendResponse({ success: false, error: 'Scan already active' });
                return;
            }

            // Get the active tab URL to set as target domain
            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                if (!tabs[0]) {
                    sendResponse({ success: false, error: 'No active tab' });
                    return;
                }

                const targetUrl = new URL(tabs[0].url);
                const targetDomain = targetUrl.hostname;
                const targetTabId = tabs[0].id;

                // Reset session on start with target domain and tab
                chrome.storage.local.set({
                    lastScan: {
                        url: tabs[0].url,
                        targetDomain: targetDomain, // Save target domain to filter scans
                        targetTabId: targetTabId, // Save target tab ID
                        results: [],
                        timestamp: new Date().toISOString(),
                        totalScripts: 0,
                        isScanning: true,
                        jsFiles: [],
                        scannedUrls: []
                    },
                    scanningActive: true
                }, () => {
                    console.log(`[JS-CredentialScanner] Scan started for domain: ${targetDomain}, tab: ${targetTabId}`);
                    // Notify ONLY the target tab to start
                    chrome.tabs.sendMessage(targetTabId, { action: 'startScanning' });
                    sendResponse({ success: true });
                });
            });
        });
        return true;
    }

    if (request.action === 'stopScanning') {
        chrome.storage.local.get(['lastScan'], (data) => {
            const currentScan = data.lastScan || {};
            currentScan.isScanning = false;
            chrome.storage.local.set({
                lastScan: currentScan,
                scanningActive: false
            });
        });

        // Notify active tab to stop
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0]) {
                chrome.tabs.sendMessage(tabs[0].id, { action: 'stopScanning' });
            }
        });
        sendResponse({ success: true });
        return true;
    }

    if (request.action === 'getStats') {
        // Obtener estadísticas de escaneos
        chrome.storage.local.get(['scanHistory', 'lastScan'], (data) => {
            const history = data.scanHistory || [];
            sendResponse({
                totalScans: history.length,
                lastScan: data.lastScan,
                currentlyScanning: data.lastScan?.isScanning || false
            });
        });
        return true;
    }

    if (request.action === 'getTabId') {
        // Return the sender's tab ID
        if (sender && sender.tab) {
            sendResponse({ tabId: sender.tab.id });
        } else {
            sendResponse({ tabId: null });
        }
        return true;
    }
});

// Manejar resultados de una página y agregarlos a la sesión
function handlePageScanResults(pageData, sender) {
    chrome.storage.local.get(['lastScan', 'scanningActive'], (data) => {
        if (!data.scanningActive) return;

        let session = data.lastScan || {
            results: [],
            totalScripts: 0,
            jsFiles: [],
            scannedUrls: [],
            targetDomain: null,
            targetTabId: null
        };

        // FILTER 0: Only process results from the target tab
        if (sender && sender.tab && session.targetTabId) {
            if (sender.tab.id !== session.targetTabId) {
                console.log(`[JS-CredentialScanner] Ignoring results from tab ${sender.tab.id}, target tab is ${session.targetTabId}`);
                return;
            }
        }

        // If no target domain is set, ignore results
        if (!session.targetDomain) {
            console.log('[JS-CredentialScanner] No target domain set, ignoring results');
            return;
        }


        // Extraer dominio raíz (incluye subdominios)
        function getRootDomain(hostname) {
            const parts = hostname.split('.');
            if (parts.length >= 3 && parts[parts.length - 2].length <= 3) {
                return parts.slice(-3).join('.');
            }
            return parts.slice(-2).join('.');
        }

        const targetRoot = getRootDomain(session.targetDomain);

        // Filter JS files to only include those from target root domain
        const targetDomainFiles = pageData.jsFiles.filter(file => {
            try {
                const fileHostname = new URL(file.url).hostname;
                return getRootDomain(fileHostname) === targetRoot;
            } catch (e) {
                return false;
            }
        });

        // Filter results to only include those from target root domain
        const targetDomainResults = pageData.results.filter(result => {
            try {
                const sourceHostname = new URL(result.source).hostname;
                return getRootDomain(sourceHostname) === targetRoot;
            } catch (e) {
                return false;
            }
        });


        // FILTER 2: Apply ignoreCrossDomain setting (if enabled, further filter within target domain)
        // This filter is already applied in content.js, so we just pass through
        // The pageData already respects the ignoreCrossDomain setting

        console.log(`[JS-CredentialScanner] Target domain: ${session.targetDomain}`);
        console.log(`[JS-CredentialScanner] Received: ${pageData.jsFiles.length} files, ${pageData.results.length} findings`);
        console.log(`[JS-CredentialScanner] After filter: ${targetDomainFiles.length} files, ${targetDomainResults.length} findings`);

        if (pageData.jsFiles.length > 0 && targetDomainFiles.length === 0) {
            console.log('[JS-CredentialScanner] WARNING: All files filtered out. File domains:');
            pageData.jsFiles.forEach(file => {
                try {
                    const url = new URL(file.url);
                    console.log(`  - ${url.hostname} (${file.url})`);
                } catch (e) {
                    console.log(`  - Invalid URL: ${file.url}`);
                }
            });
        }


        // 1. Merge Scanned URLs (Scripts)
        const existingUrls = new Set(session.scannedUrls || []);
        const newFiles = [];

        targetDomainFiles.forEach(file => {
            if (!existingUrls.has(file.url)) {
                existingUrls.add(file.url);
                newFiles.push(file);
            }
        });

        // Add new files to session
        session.jsFiles = [...(session.jsFiles || []), ...newFiles];
        session.scannedUrls = Array.from(existingUrls);
        session.totalScripts = existingUrls.size;

        // 2. Merge Findings (Deduplicate based on unique key)
        const existingFindings = new Set(session.results.map(r =>
            `${r.pattern}:${r.match}:${r.source}:${r.lineNumber}`
        ));

        const newFindings = [];
        targetDomainResults.forEach(finding => {
            const key = `${finding.pattern}:${finding.match}:${finding.source}:${finding.lineNumber}`;
            if (!existingFindings.has(key)) {
                existingFindings.add(key);
                console.log(`[Background Debug] Finding ${finding.pattern} - aiValidated:`, finding.aiValidated);
                newFindings.push(finding);
            }
        });

        session.results = [...(session.results || []), ...newFindings];
        session.timestamp = new Date().toISOString();
        session.isScanning = true;

        // Recalcular findingsCount de cada archivo basado en los resultados reales
        if (session.jsFiles) {
            session.jsFiles = session.jsFiles.map(file => {
                const fileResults = session.results.filter(r => r.source === file.url);
                return {
                    ...file,
                    findingsCount: fileResults.length,
                    criticalCount: fileResults.filter(r => r.severity === 'critical').length,
                    highCount: fileResults.filter(r => r.severity === 'high').length,
                    mediumCount: fileResults.filter(r => r.severity === 'medium').length,
                    lowCount: fileResults.filter(r => r.severity === 'low').length
                };
            });
        }

        // Save updated session
        chrome.storage.local.set({ lastScan: session }, () => {
            console.log(`[JS-CredentialScanner] Session updated: ${session.totalScripts} scripts, ${session.results.length} findings (domain: ${session.targetDomain})`);

            // Notify popup
            chrome.runtime.sendMessage({ action: 'sessionUpdate' }).catch(() => { });

            // Check for critical findings in the NEW batch
            if (newFindings.length > 0) {
                checkForCriticalFindings(newFindings);
            }
        });
    });
}

// Verificar hallazgos críticos y enviar notificaciones
function checkForCriticalFindings(newFindings) {
    chrome.storage.local.get(['settings'], (data) => {
        if (!data.settings?.notifyOnFindings) return;

        const critical = newFindings.filter(r => r.severity === 'critical');

        if (critical.length > 0) {
            // Solo notificar si hay permisos de notificaciones
            if (chrome.notifications) {
                chrome.notifications.create({
                    type: 'basic',
                    iconUrl: 'icon48.png',
                    title: 'JS-CredentialScanner Alert',
                    message: `Se encontraron ${critical.length} nuevas credenciales críticas`,
                    priority: 2
                });
            }
        }
    });
}

// Listener para cuando una pestaña se actualiza
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete') {
        // Verificar si el escaneo continuo debe estar activo
        chrome.storage.local.get(['scanningActive'], (data) => {
            if (data.scanningActive) {
                console.log('[JS-CredentialScanner] Página recargada, continuando sesión...');
                // Inject content script if needed or just let it run (it auto-runs on load)
            }
        });
    }
});

// Mantener el service worker activo
chrome.runtime.onConnect.addListener((port) => {
    console.log('[JS-CredentialScanner] Popup conectado');
});
