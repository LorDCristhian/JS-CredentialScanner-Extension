// Popup script - Maneja la interfaz del usuario con escaneo continuo

let currentResults = [];
let currentFilter = 'all';
let isScanning = false;

// Elementos del DOM
const scanButton = document.getElementById('scanButton');
const ignoreCrossDomainCheckbox = document.getElementById('ignoreCrossDomain');
const statusElement = document.getElementById('status');
const resultsSection = document.getElementById('resultsSection');
const resultsList = document.getElementById('resultsList');
const exportBtn = document.getElementById('exportBtn');

// Estadísticas
const totalScriptsEl = document.getElementById('totalScripts');
const totalFindingsEl = document.getElementById('totalFindings');

// Tab elements
const tabBtns = document.querySelectorAll('.tab-btn');
const filesList = document.getElementById('filesList');

// Animated Counter Function
function animateCounter(element, target, duration = 800) {
    // Clear any existing animation timer
    if (element._counterTimer) {
        clearInterval(element._counterTimer);
    }

    const start = parseInt(element.textContent) || 0;

    // If already at target, don't animate
    if (start === target) {
        return;
    }

    const increment = (target - start) / (duration / 16);
    let current = start;

    element._counterTimer = setInterval(() => {
        current += increment;
        if ((increment > 0 && current >= target) || (increment < 0 && current <= target)) {
            element.textContent = target;
            clearInterval(element._counterTimer);
            element._counterTimer = null;
        } else {
            element.textContent = Math.floor(current);
        }
    }, 16);
}

// Update Scan Button State
function updateScanButton(scanning) {
    const container = scanButton.parentElement; // Get the scan-button-container
    const glow = container.querySelector('.scan-button-glow');
    const content = scanButton.querySelector('.scan-button-content');
    const icon = scanButton.querySelector('.scan-button-icon path, .scan-button-icon rect');
    const title = scanButton.querySelector('.scan-button-title');
    const subtitle = scanButton.querySelector('.scan-button-subtitle');

    if (scanning) {
        // Change to "Detener" state
        glow.classList.remove('idle');
        glow.classList.add('scanning');
        content.classList.remove('idle');
        content.classList.add('scanning');

        // Change icon to square (stop)
        icon.outerHTML = '<rect x="6" y="6" width="12" height="12" fill="white" stroke="currentColor" stroke-width="2"/>';

        title.textContent = 'Detener';
        subtitle.textContent = 'Analizando scripts...';
    } else {
        // Change to "Iniciar Escaneo" state
        glow.classList.remove('scanning');
        glow.classList.add('idle');
        content.classList.remove('scanning');
        content.classList.add('idle');

        // Change icon to play
        const svgIcon = scanButton.querySelector('.scan-button-icon');
        svgIcon.innerHTML = '<path d="M8 5V19L19 12L8 5Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="white"/>';

        title.textContent = 'Iniciar Escaneo';
        subtitle.textContent = 'Click para comenzar';
    }
}

// Update Stats with Animation
function updateStats(data) {
    const newScripts = data.totalScripts || 0;
    const newFindings = data.count || 0;

    animateCounter(totalScriptsEl, newScripts);
    animateCounter(totalFindingsEl, newFindings);
}

// Cargar patrones custom al inicio
chrome.storage.local.get(['patternsConfig', 'scanningActive'], (data) => {
    if (data.patternsConfig) {
        patternsConfig = data.patternsConfig || {};

        // Ensure each pattern has a defaultSeverity stored
        CREDENTIAL_PATTERNS.forEach(p => {
            if (patternsConfig[p.name]) {
                if (!patternsConfig[p.name].defaultSeverity) {
                    patternsConfig[p.name].defaultSeverity = p.severity;
                }
            }
        });

        // Cargar custom patterns si existen
        loadCustomPatterns();
    }

    // Si el escaneo estaba activo, iniciarlo en esta nueva página
    if (data.scanningActive) {
        console.log('[JS-CredentialScanner] Escaneo continuo activado - iniciando en esta página');
        // Resetear flag local para permitir inicio en nueva página
        isScanning = false;
        startContinuousScanning();
    }
});

// Función para cargar patrones custom en CREDENTIAL_PATTERNS
function loadCustomPatterns() {
    // Limpiar patrones custom existentes para evitar duplicados al recargar
    CREDENTIAL_PATTERNS = CREDENTIAL_PATTERNS.filter(p => !patternsConfig[p.name] || !patternsConfig[p.name].custom);

    Object.keys(patternsConfig).forEach(name => {
        const config = patternsConfig[name];
        if (config.custom && config.pattern) {
            try {
                const regex = new RegExp(config.pattern, config.flags || 'gi');
                // Agregar si no existe ya
                if (!CREDENTIAL_PATTERNS.find(p => p.name === name)) {
                    CREDENTIAL_PATTERNS.push({
                        name: name,
                        pattern: regex,
                        severity: config.severity,
                        description: config.description
                    });
                }
            } catch (e) {
                console.error(`[Popup] Error cargando patrón custom ${name}:`, e);
            }
        }
    });
}

// Cargar estado al abrir el popup
chrome.storage.local.get(['lastScan', 'scanningActive', 'ignoreCrossDomain'], (data) => {
    console.log('[Popup] Loading initial data:', data);

    // Restaurar configuración
    if (data.ignoreCrossDomain !== undefined) {
        ignoreCrossDomainCheckbox.checked = data.ignoreCrossDomain;
    }

    // Restaurar estado de escaneo
    if (data.scanningActive) {
        isScanning = true;
        updateScanButton(true);
        console.log('[Popup] Scanning is active');
    }

    // Cargar último escaneo
    if (data.lastScan && data.lastScan.results) {
        console.log(`[Popup] Loading ${data.lastScan.results.length} results from domain: ${data.lastScan.targetDomain}`);
        currentResults = data.lastScan.results;
        displayResults(currentResults);
        displayJSFiles(data.lastScan.jsFiles || []);
        updateStats({
            count: data.lastScan.results.length,
            results: data.lastScan.results,
            totalScripts: data.lastScan.totalScripts
        });

        if (data.lastScan.results.length > 0) {
            exportBtn.disabled = false;
        }

        // Don't show status banner by default to match reference design
        // if (data.lastScan.isScanning) {
        //     showStatus('Escaneo continuo iniciado - Monitoreando archivos JS...', 'success');
        // } else if (data.lastScan.results.length > 0) {
        //     showStatus(`Último escaneo: ${new Date(data.lastScan.timestamp).toLocaleString()}`, 'info');
        // }
    }
});

// Event listener para el botón de escaneo unificado
scanButton.addEventListener('click', async () => {
    if (isScanning) {
        stopScanning();
    } else {
        startContinuousScanning();
    }
});

async function startContinuousScanning() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const ignoreCrossDomain = ignoreCrossDomainCheckbox.checked;

    // Guardar configuración
    chrome.storage.local.set({
        scanningActive: true,
        ignoreCrossDomain: ignoreCrossDomain
    });

    showStatus('Iniciando escaneo...', 'info');

    // Enviar mensaje al BACKGROUND para iniciar escaneo (background se encarga de notificar al content script)
    chrome.runtime.sendMessage({
        action: 'startScanning',
        ignoreCrossDomain: ignoreCrossDomain
    }, (response) => {
        if (chrome.runtime.lastError) {
            showStatus('⚠️ Error al iniciar escaneo', 'error');
            console.error(chrome.runtime.lastError);
            return;
        }

        if (response && response.success) {
            isScanning = true;
            updateScanButton(true);
            showStatus('Escaneo continuo iniciado - Monitoreando archivos JS...', 'success');
        } else if (response && response.error === 'Scan already active') {
            // Scan is already active, this is expected - don't show error
            isScanning = true;
            updateScanButton(true);
            // Don't show any status message, just update the button
        } else {
            showStatus('⚠️ No se pudo iniciar el escaneo', 'error');
        }
    });
}

async function stopScanning() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    // Guardar configuración
    chrome.storage.local.set({ scanningActive: false });

    // Enviar mensaje al content script
    chrome.tabs.sendMessage(tab.id, { action: 'stopScanning' }, (response) => {
        if (chrome.runtime.lastError) {
            showStatus('Error: No se pudo detener el escaneo', 'error');
            return;
        }

        if (response && response.success) {
            isScanning = false;
            updateScanButton(false);
            showStatus(''); // Clear status message when stopping scan
            // showStatus('Escaneo detenido', 'info'); // Commented out to avoid showing status message
        }
    });
}


// Event listener para el checkbox de dominio
ignoreCrossDomainCheckbox.addEventListener('change', async () => {
    const ignoreCrossDomain = ignoreCrossDomainCheckbox.checked;

    // Guardar preferencia
    chrome.storage.local.set({ ignoreCrossDomain: ignoreCrossDomain });

    // Si el escaneo está activo, actualizar la configuración
    if (isScanning) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        chrome.tabs.sendMessage(tab.id, {
            action: 'updateSettings',
            ignoreCrossDomain: ignoreCrossDomain
        });

        showStatus(`Configuración actualizada: ${ignoreCrossDomain ? 'Ignorando' : 'Incluyendo'} archivos externos`, 'info');
    }
});

// Event listeners para filtros
document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        // Update active state
        document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        // Apply filter
        currentFilter = btn.dataset.filter;
        displayResults(currentResults);
    });
});

// Event listener para exportar
exportBtn.addEventListener('click', () => {
    exportResults(currentResults);
});

// Event listener para limpiar resultados
const clearBtn = document.getElementById('clearBtn');
clearBtn.addEventListener('click', () => {
    if (confirm('¿Estás seguro de que quieres limpiar todos los resultados actuales?')) {
        // Limpiar solo la vista del popup
        currentResults = [];

        // Limpiar storage (solo la vista)
        chrome.storage.local.set({
            lastScan: {
                url: window.location.href,
                results: [],
                timestamp: new Date().toISOString(),
                totalScripts: 0,
                isScanning: isScanning,
                jsFiles: []
            }
        });

        // Actualizar UI
        displayResults([]);
        displayJSFiles([]);
        updateStats({
            count: 0,
            results: [],
            totalScripts: 0
        });

        exportBtn.disabled = true;
        // showStatus('✓ Vista limpiada - Los archivos ya escaneados no se volverán a analizar', 'info'); // Commented out to avoid showing status message
    }
});

// Listener para actualizaciones en tiempo real desde el content script o background
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'scanUpdate' || request.action === 'sessionUpdate') {
        // Recargar datos del storage (ahora agregados por background)
        chrome.storage.local.get(['lastScan'], (data) => {
            if (data.lastScan && data.lastScan.results) {
                currentResults = data.lastScan.results;
                displayResults(currentResults);
                displayJSFiles(data.lastScan.jsFiles || []);
                updateStats({
                    count: data.lastScan.results.length,
                    results: data.lastScan.results,
                    totalScripts: data.lastScan.totalScripts
                });

                if (data.lastScan.results.length > 0) {
                    exportBtn.disabled = false;
                }
            }
        });
    }
});

// Event listeners para los botones de las pestañas
tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        // Remover 'active' de todos los botones y secciones
        tabBtns.forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));

        // Añadir 'active' al botón y sección correspondientes
        btn.classList.add('active');
        const tabName = btn.dataset.tab;
        document.getElementById(tabName + 'Tab').classList.add('active');

        // Si se cambia a la pestaña de archivos, recargar la lista
        if (tabName === 'files') {
            chrome.storage.local.get(['lastScan'], (data) => {
                if (data.lastScan && data.lastScan.jsFiles) {
                    console.log('[Popup] Mostrando archivos JS:', data.lastScan.jsFiles.length);
                    displayJSFiles(data.lastScan.jsFiles);
                } else {
                    console.log('[Popup] No hay datos de jsFiles');
                    displayJSFiles([]);
                }
            });
        }
    });
});

// Función para mostrar estado
function showStatus(message, type) {
    if (!message) {
        statusElement.textContent = '';
        statusElement.className = 'status-message';
        return;
    }
    statusElement.textContent = message;
    statusElement.className = `status-message ${type}`;
}

// Función para actualizar conteos en botones de filtro
function updateFilterCounts(results) {
    const counts = {
        all: results.length,
        critical: results.filter(r => r.severity === 'critical').length,
        high: results.filter(r => r.severity === 'high').length,
        medium: results.filter(r => r.severity === 'medium').length,
        low: results.filter(r => r.severity === 'low').length
    };

    document.getElementById('countAll').textContent = `(${counts.all})`;
    document.getElementById('countCritical').textContent = `(${counts.critical})`;
    document.getElementById('countHigh').textContent = `(${counts.high})`;
    document.getElementById('countMedium').textContent = `(${counts.medium})`;
    document.getElementById('countLow').textContent = `(${counts.low})`;
}


// Función para mostrar resultados
function displayResults(results) {
    if (!results || results.length === 0) {
        resultsList.innerHTML = `
      <div class="empty-state">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2"/>
          <path d="M12 6V12L16 14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>
        <p>No se encontraron credenciales</p>
        <p class="empty-subtitle">${isScanning ? 'Monitoreando la página...' : 'Inicia el escaneo para comenzar'}</p>
      </div>
    `;
        updateFilterCounts([]); // Reset counts to 0
        return;
    }

    // Update filter counts
    updateFilterCounts(results);

    // Filtrar resultados
    let filteredResults = results;
    if (currentFilter !== 'all') {
        filteredResults = results.filter(r => r.severity === currentFilter);
    }

    if (filteredResults.length === 0) {
        resultsList.innerHTML = `
      <div class="empty-state">
        <p>No hay resultados para este filtro</p>
        <p class="empty-subtitle">Intenta con otro filtro</p>
      </div>
    `;
        return;
    }

    // Ordenar por severidad
    const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
    filteredResults.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

    // Iconos SVG para cada severidad
    const severityIcons = {
        critical: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="12" y1="9" x2="12" y2="13" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="12" y1="17" x2="12.01" y2="17" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        high: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="12" y1="8" x2="12" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="12" y1="16" x2="12.01" y2="16" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        medium: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="12" y1="16" x2="12" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="12" y1="8" x2="12.01" y2="8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        low: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 16v-4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 8h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    };

    // Renderizar resultados con nuevo diseño
    resultsList.innerHTML = filteredResults.map(finding => {
        const icon = severityIcons[finding.severity] || severityIcons.low;

        return `
    <div class="finding-card severity-${finding.severity}">
      <div class="finding-content">
        <div class="finding-icon ${finding.severity}">
          ${icon}
        </div>
        <div class="finding-details">
          <div class="finding-header">
            <div>
              <div class="finding-title">${escapeHtml(finding.description)}</div>
              <div class="finding-description">${escapeHtml(finding.pattern)}</div>
            </div>
            <div class="finding-badges">
              ${(() => {
                console.log(`[Popup Debug] ${finding.pattern} - aiValidated:`, finding.aiValidated);
                return finding.aiValidated ? '<span class="ai-badge" title="Validado con IA">IA</span>' : '';
            })()}
              <span class="severity-badge ${finding.severity}">${finding.severity.toUpperCase()}</span>
              <button class="review-btn" title="Marcar como revisado" data-finding-id="${finding.pattern}:${finding.match}:${finding.source}:${finding.lineNumber}">
                <svg class="eye-icon eye-open" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                <svg class="eye-icon eye-closed" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="display: none;">
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <line x1="1" y1="1" x2="23" y2="23" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>
            </div>
          </div>
          <div class="finding-match">${escapeHtml(truncate(finding.match, 60))}</div>
          <div class="finding-meta">
            <span class="finding-source">📄 <a href="${escapeHtml(finding.source)}" target="_blank" rel="noopener noreferrer" class="source-link">${escapeHtml(finding.source)}</a> <span class="highlight">línea ${finding.lineNumber}</span></span>
          </div>
        </div>
      </div>
    </div>
  `;
    }).join('');

    // Agregar event listeners para los botones de revisión
    setTimeout(() => {
        const reviewButtons = document.querySelectorAll('.review-btn');
        reviewButtons.forEach(btn => {
            const findingId = btn.dataset.findingId;
            const eyeOpen = btn.querySelector('.eye-open');
            const eyeClosed = btn.querySelector('.eye-closed');

            // Cargar estado de revisión desde storage
            const reviewedFindings = JSON.parse(localStorage.getItem('reviewedFindings') || '{}');
            if (reviewedFindings[findingId]) {
                btn.closest('.finding-card').classList.add('reviewed');
                btn.classList.add('reviewed');
                btn.title = 'Marcar como no revisado';
                // Mostrar ojo tachado
                eyeOpen.style.display = 'none';
                eyeClosed.style.display = 'block';
            }

            // Agregar click handler
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleReviewStatus(findingId, btn);
            });
        });
    }, 0);
}

// Función para alternar el estado de revisión
function toggleReviewStatus(findingId, button) {
    const card = button.closest('.finding-card');
    const eyeOpen = button.querySelector('.eye-open');
    const eyeClosed = button.querySelector('.eye-closed');
    const reviewedFindings = JSON.parse(localStorage.getItem('reviewedFindings') || '{}');

    if (reviewedFindings[findingId]) {
        // Marcar como NO revisado
        delete reviewedFindings[findingId];
        card.classList.remove('reviewed');
        button.classList.remove('reviewed');
        button.title = 'Marcar como revisado';
        // Mostrar ojo abierto
        eyeOpen.style.display = 'block';
        eyeClosed.style.display = 'none';
    } else {
        // Marcar como revisado
        reviewedFindings[findingId] = {
            timestamp: new Date().toISOString(),
            reviewed: true
        };
        card.classList.add('reviewed');
        button.classList.add('reviewed');
        button.title = 'Marcar como no revisado';
        // Mostrar ojo tachado
        eyeOpen.style.display = 'none';
        eyeClosed.style.display = 'block';
    }

    // Guardar en localStorage
    localStorage.setItem('reviewedFindings', JSON.stringify(reviewedFindings));
}

// Función para mostrar archivos JS detectados
function displayJSFiles(jsFiles) {
    console.log('[displayJSFiles] Recibidos:', jsFiles ? jsFiles.length : 0, 'archivos');

    if (!jsFiles || jsFiles.length === 0) {
        filesList.innerHTML = `
      <div class="empty-state">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M13 2H6C5.46957 2 4.96086 2.21071 4.58579 2.58579C4.21071 2.96086 4 3.46957 4 4V20C4 20.5304 4.21071 21.0391 4.58579 21.4142C4.96086 21.7893 5.46957 22 6 22H18C18.5304 22 19.0391 21.7893 19.4142 21.4142C19.7893 21.0391 20 20.5304 20 20V9L13 2Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M13 2V9H20" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <p>No hay archivos JS detectados</p>
        <p class="empty-subtitle">${isScanning ? 'Escaneando...' : 'Inicia el escaneo'}</p>
      </div>
    `;
        return;
    }

    console.log('[displayJSFiles] Renderizando archivos:', jsFiles.map(f => f.url));

    // Iconos SVG para archivos
    const successIcon = '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><polyline points="22 4 12 14.01 9 11.01" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const warningIcon = '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="12" y1="9" x2="12" y2="13" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="12" y1="17" x2="12.01" y2="17" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    // Renderizar archivos JS con nuevo diseño
    filesList.innerHTML = jsFiles.map(file => {
        const fileName = file.url.split('/').pop() || file.url;
        const hasFindings = file.findingsCount > 0;
        const icon = hasFindings ? warningIcon : successIcon;
        const iconClass = hasFindings ? 'warning' : 'success';

        return `
    <div class="file-card">
      <div class="finding-content">
        <div class="file-icon ${iconClass}">
          ${icon}
        </div>
        <div class="finding-details">
          <div class="finding-header">
            <div>
              <div class="finding-title">${escapeHtml(fileName)}</div>
              <div class="finding-description">Severidad: ${hasFindings ? 'Con hallazgos' : 'Sin hallazgos'}</div>
            </div>
            ${hasFindings ? `<span class="severity-badge medium">TOTAL: ${file.findingsCount}</span>` : `<span class="severity-badge low">SIN HALLAZGOS</span>`}
          </div>
          <div class="finding-source" style="margin-top: 8px;">
            📄 ${escapeHtml(file.url)}
          </div>
          ${hasFindings ? `
          <div class="file-stats" style="margin-top: 8px; display: flex; gap: 6px; flex-wrap: wrap;">
            ${file.criticalCount > 0 ? `<span class="stat-badge critical">Críticos: ${file.criticalCount}</span>` : ''}
            ${file.highCount > 0 ? `<span class="stat-badge high">Altos: ${file.highCount}</span>` : ''}
            ${file.mediumCount > 0 ? `<span class="stat-badge medium">Medios: ${file.mediumCount}</span>` : ''}
            ${file.lowCount > 0 ? `<span class="stat-badge low">Bajos: ${file.lowCount}</span>` : ''}
          </div>
          ` : ''}
        </div>
      </div>
    </div>
  `;
    }).join('');
}

// Función para exportar resultados
function exportResults(results) {
    chrome.storage.local.get(['lastScan'], (data) => {
        const exportData = {
            scan: data.lastScan,
            exportedAt: new Date().toISOString(),
            tool: 'JS-CredentialScanner v1.0.0',
            continuousMode: true
        };

        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `credential-scan-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);

        showStatus('✓ Resultados exportados correctamente', 'success');
    });
}

// Utilidades
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function truncate(str, length) {
    if (str.length <= length) return str;
    return str.substring(0, length) + '...';
}

// ===== PATTERN CONFIGURATION =====

let patternsConfig = {};
let currentSeverityFilter = 'all';

// Cargar configuración de patrones
function loadPatternsConfig() {
    chrome.storage.local.get(['patternsConfig'], (data) => {
        if (data.patternsConfig) {
            patternsConfig = data.patternsConfig;
        } else {
            // Inicializar configuración por defecto - todos habilitados
            patternsConfig = {};
            CREDENTIAL_PATTERNS.forEach(p => {
                patternsConfig[p.name] = {
                    enabled: true,
                    custom: false,
                    severity: p.severity,
                    defaultSeverity: p.severity // Store default severity
                };
            });
            savePatternsConfig();
        }
        loadCustomPatterns(); // Ensure custom patterns are loaded into CREDENTIAL_PATTERNS
        displayPatterns();
    });
}

// Guardar configuración
function savePatternsConfig() {
    chrome.storage.local.set({ patternsConfig: patternsConfig }, () => {
        console.log('[Popup] Configuración de patrones guardada.');
        // Notificar al background script para que actualice sus patrones
        chrome.runtime.sendMessage({ action: 'updatePatterns', patternsConfig: patternsConfig });

        // Notificar también a la pestaña activa si hay escaneo en curso
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0]) {
                chrome.tabs.sendMessage(tabs[0].id, {
                    action: 'updatePatterns',
                    patternsConfig: patternsConfig
                }).catch(() => {
                    // Ignorar error si el content script no está listo
                });
            }
        });
    });
}

// Mostrar patrones
function displayPatterns() {
    const patternsList = document.getElementById('patternsList');

    // Filtrar por severidad
    let filteredPatterns = CREDENTIAL_PATTERNS;
    if (currentSeverityFilter !== 'all') {
        filteredPatterns = CREDENTIAL_PATTERNS.filter(p => {
            const config = patternsConfig[p.name] || {};
            const severity = config.severity || p.severity;
            return severity === currentSeverityFilter;
        });
    }

    if (filteredPatterns.length === 0) {
        patternsList.innerHTML = '<div class="empty-state"><p>No hay patrones en esta categoría</p></div>';
        return;
    }

    // Sort patterns by name for consistent display
    filteredPatterns.sort((a, b) => a.name.localeCompare(b.name));

    patternsList.innerHTML = filteredPatterns.map(pattern => {
        const config = patternsConfig[pattern.name] || { enabled: true, custom: false };
        const severity = config.severity || pattern.severity;
        const isEnabled = config.enabled !== false;
        const isCustom = config.custom === true;
        const isDefaultSeverity = severity === (config.defaultSeverity || pattern.severity);

        // Mostrar patrón correctamente
        let patternDisplay;
        if (isCustom && config.pattern) {
            // Para custom, mostrar patrón guardado + flags
            patternDisplay = `/${config.pattern}/${config.flags || 'gi'}`;
        } else {
            // Para predefinidos, usar toString (ya viene bien formateado)
            patternDisplay = pattern.pattern.toString();
        }

        return `
      <div class="pattern-card severity-${severity} ${!isEnabled ? 'disabled' : ''}">
        <div class="pattern-header">
          <div class="pattern-title-row">
            <input type="checkbox" class="pattern-toggle" data-pattern="${escapeHtml(pattern.name)}" ${isEnabled ? 'checked' : ''}>
            <span class="pattern-name">${escapeHtml(pattern.name)}</span>
          </div>
          <div class="pattern-badges">
            <span class="pattern-severity-badge ${severity}" data-pattern="${escapeHtml(pattern.name)}" title="Click para cambiar severidad">
              ${severity.toUpperCase()}
            </span>
            <button class="pattern-action-btn reset" data-pattern="${escapeHtml(pattern.name)}" title="Restablecer a default" ${isDefaultSeverity ? 'disabled' : ''}>↺</button>
            ${isCustom ? '<span class="pattern-type-badge custom">CUSTOM</span>' : '<span class="pattern-type-badge">DEFAULT</span>'}
            ${isCustom ? `<button class="pattern-action-btn delete" data-pattern="${escapeHtml(pattern.name)}" title="Eliminar">🗑️</button>` : ''}
          </div>
        </div>
        <div class="pattern-description">${escapeHtml(pattern.description)}</div>
        <div class="pattern-regex">${escapeHtml(patternDisplay)}</div>
      </div>
    `;
    }).join('');

    // Event listeners para toggles
    document.querySelectorAll('.pattern-toggle').forEach(toggle => {
        toggle.addEventListener('change', (e) => {
            const patternName = e.target.dataset.pattern;
            togglePattern(patternName, e.target.checked);
        });
    });

    // Event listeners para cambiar severidad
    document.querySelectorAll('.pattern-severity-badge').forEach(badge => {
        badge.addEventListener('click', (e) => {
            const patternName = e.target.dataset.pattern;
            showSeverityMenu(patternName, e.target);
        });
    });

    // Event listeners para eliminar custom patterns
    document.querySelectorAll('.pattern-action-btn.delete').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const patternName = e.target.dataset.pattern;
            deleteCustomPattern(patternName);
        });
    });

    // Reset severity to default
    function resetPatternSeverity(name) {
        const cfg = patternsConfig[name];
        if (!cfg) return;
        // Use stored defaultSeverity if exists, otherwise fallback to original pattern severity
        const defaultSev = cfg.defaultSeverity || (CREDENTIAL_PATTERNS.find(p => p.name === name) || {}).severity;
        cfg.severity = defaultSev;
        savePatternsConfig();
        displayPatterns();
        showStatus(`Severidad de ${name} restablecida a ${defaultSev}`, 'info');
    }

    // Listener for reset buttons
    document.querySelectorAll('.pattern-action-btn.reset').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const patternName = e.target.dataset.pattern;
            resetPatternSeverity(patternName);
        });
    });
}

// Toggle patrón
function togglePattern(name, enabled) {
    if (!patternsConfig[name]) {
        patternsConfig[name] = { custom: false };
    }
    patternsConfig[name].enabled = enabled;
    savePatternsConfig();
    displayPatterns();
    showStatus(`Patrón ${name} ${enabled ? 'habilitado' : 'deshabilitado'}`, 'info');
}

// Cambiar severidad
function showSeverityMenu(name, targetElement) {
    const severities = ['critical', 'high', 'medium', 'low'];
    const currentSeverity = patternsConfig[name]?.severity || CREDENTIAL_PATTERNS.find(p => p.name === name)?.severity || 'medium';

    const nextSeverity = severities[(severities.indexOf(currentSeverity) + 1) % severities.length];

    if (!patternsConfig[name]) {
        patternsConfig[name] = { custom: false, enabled: true };
    }
    patternsConfig[name].severity = nextSeverity;

    // Actualizar severidad en CREDENTIAL_PATTERNS (para que displayPatterns lo refleje inmediatamente)
    const pattern = CREDENTIAL_PATTERNS.find(p => p.name === name);
    if (pattern) {
        pattern.severity = nextSeverity;
    }

    savePatternsConfig();
    displayPatterns();
    showStatus(`Severidad de ${name} cambiada a ${nextSeverity}`, 'info');
}

// Eliminar patrón custom
function deleteCustomPattern(name) {
    if (confirm(`¿Eliminar el patrón personalizado "${name}"?`)) {
        // Eliminar de CREDENTIAL_PATTERNS
        const index = CREDENTIAL_PATTERNS.findIndex(p => p.name === name);
        if (index !== -1) {
            CREDENTIAL_PATTERNS.splice(index, 1);
        }

        // Eliminar de config
        delete patternsConfig[name];

        savePatternsConfig();
        displayPatterns();
        showStatus(`Patrón ${name} eliminado`, 'info');
    }
}

// Event listeners para filtros de severidad
document.querySelectorAll('.severity-filter').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.severity-filter').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentSeverityFilter = btn.dataset.severity;
        displayPatterns();
    });
});

// Modal para agregar patrón
const patternModal = document.getElementById('patternModal');
const addPatternBtn = document.getElementById('addPatternBtn');
const cancelPatternBtn = document.getElementById('cancelPattern');
const patternForm = document.getElementById('patternForm');

addPatternBtn.addEventListener('click', () => {
    patternModal.style.display = 'flex';
    patternForm.reset();
});

cancelPatternBtn.addEventListener('click', () => {
    patternModal.style.display = 'none';
});

// Click en overlay para cerrar
document.querySelector('.modal-overlay').addEventListener('click', () => {
    patternModal.style.display = 'none';
});

// Submit form
patternForm.addEventListener('submit', (e) => {
    e.preventDefault();

    const name = document.getElementById('patternName').value.trim();
    let regexStr = document.getElementById('patternRegex').value.trim();
    const description = document.getElementById('patternDescription').value.trim();
    const severity = document.getElementById('patternSeverity').value;
    let flags = document.getElementById('patternFlags').value.trim() || 'gi';

    // Limpiar regex si el usuario incluyó delimitadores
    // Detectar si empieza con / y termina con /flags
    const regexMatch = regexStr.match(/^\/(.+?)\/([gimsuvy]*)$/);
    if (regexMatch) {
        // Usuario incluyó delimitadores, extraer patrón y flags
        regexStr = regexMatch[1];
        if (regexMatch[2]) {
            flags = regexMatch[2]; // Usar flags del patrón
        }
        console.log('[Popup] Regex limpiada:', regexStr, 'Flags:', flags);
    }

    // Validar regex
    try {
        const regex = new RegExp(regexStr, flags);

        // Check for duplicate name
        if (CREDENTIAL_PATTERNS.some(p => p.name === name)) {
            alert(`Ya existe un patrón con el nombre "${name}". Por favor, usa un nombre diferente.`);
            return;
        }

        // Agregar a CREDENTIAL_PATTERNS
        CREDENTIAL_PATTERNS.push({
            name: name,
            pattern: regex,
            severity: severity,
            description: description
        });

        // Agregar a config
        patternsConfig[name] = {
            enabled: true,
            custom: true,
            severity: severity,
            defaultSeverity: severity,
            pattern: regexStr,  // Guardar patrón limpio
            flags: flags,
            description: description
        };

        savePatternsConfig();
        displayPatterns();
        patternModal.style.display = 'none';
        showStatus(`✓ Patrón "${name}" agregado correctamente`, 'success');

    } catch (error) {
        alert(`Error en la expresión regular: ${error.message}`);
    }
});

// Cargar patrones al cambiar a la pestaña de config
document.querySelector('[data-tab="config"]').addEventListener('click', () => {
    loadPatternsConfig();
});

// ===== THEME HANDLING =====
const themeToggleBtn = document.getElementById('themeToggle');
const sunIcon = document.querySelector('.sun-icon');
const moonIcon = document.querySelector('.moon-icon');

// Initialize theme
function initTheme() {
    chrome.storage.local.get(['theme'], (data) => {
        const savedTheme = data.theme;
        const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;

        let theme = savedTheme;
        if (!theme) {
            theme = systemPrefersDark ? 'dark' : 'light';
        }

        applyTheme(theme);
    });
}

function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);

    if (theme === 'dark') {
        sunIcon.style.display = 'block';
        moonIcon.style.display = 'none';
    } else {
        sunIcon.style.display = 'none';
        moonIcon.style.display = 'block';
    }

    // Save preference
    chrome.storage.local.set({ theme: theme });
}

themeToggleBtn.addEventListener('click', () => {
    const currentTheme = document.documentElement.getAttribute('data-theme');
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    applyTheme(newTheme);
});

// Initialize on load
initTheme();

// ==================== AI CONFIGURATION ====================

// 1. Cargar configuración de IA al abrir popup
/**
 * Consulta la API del proveedor para obtener los modelos disponibles
 * y almacena sus capacidades para evitar errores de parámetros
 */
async function fetchModelsFromAPI(provider, apiKey) {
    // Limpiar cache de modelos anteriores
    AI_CONFIG.fetchedModels = {};

    switch (provider) {
        case 'openai': {
            const baseUrl = 'https://api.openai.com';
            const response = await fetch(`${baseUrl}/v1/models`, {
                headers: { 'Authorization': `Bearer ${apiKey}` }
            });
            if (!response.ok) {
                const errorText = await response.text().catch(() => '');
                throw new Error(`OpenAI API error (${response.status}): ${errorText.substring(0, 100)}`);
            }
            const data = await response.json();
            console.log('[AI Config] OpenAI raw models count:', data.data?.length);
            const allModels = data.data || [];

            // Filtrar modelos de chat/completions
            let chatModels = allModels
                .filter(m => /^(gpt-|o1|o3|o4|chatgpt|ft:gpt)/.test(m.id) && !m.id.includes('realtime') && !m.id.includes('audio'));

            if (chatModels.length === 0) {
                console.warn('[AI Config] Filtro OpenAI no encontró modelos de chat, mostrando todos');
                chatModels = allModels;
            }

            // Detectar capacidades de cada modelo y cachearlas
            chatModels.forEach(m => {
                const isReasoning = /^(o1|o3|o4)/.test(m.id);
                const isLegacy = /^(gpt-3\.5|gpt-4(?!o))/.test(m.id);
                AI_CONFIG.fetchedModels[m.id] = {
                    id: m.id,
                    provider: 'openai',
                    tokenParam: isLegacy ? 'max_tokens' : 'max_completion_tokens',
                    supportsTemperature: !isReasoning,
                    supportsJsonFormat: !isReasoning,
                    supportsSystemMessage: !isReasoning
                };
            });

            console.log('[AI Config] Capacidades OpenAI cacheadas:', Object.keys(AI_CONFIG.fetchedModels).length, 'modelos');

            return chatModels
                .sort((a, b) => a.id.localeCompare(b.id))
                .map(m => {
                    const caps = AI_CONFIG.fetchedModels[m.id];
                    const tags = [];
                    if (!caps.supportsTemperature) tags.push('reasoning');
                    if (caps.tokenParam === 'max_tokens') tags.push('legacy');
                    const suffix = tags.length > 0 ? ` [${tags.join(', ')}]` : '';
                    return { id: m.id, name: m.id, description: suffix };
                });
        }
        case 'gemini': {
            const baseUrl = 'https://generativelanguage.googleapis.com/v1beta';
            const response = await fetch(`${baseUrl}/models?key=${apiKey}`);
            if (!response.ok) throw new Error(`Gemini API error (${response.status})`);
            const data = await response.json();

            const contentModels = data.models
                .filter(m => m.supportedGenerationMethods?.includes('generateContent'));

            // Cachear capacidades de Gemini desde la respuesta de la API
            contentModels.forEach(m => {
                const modelId = m.name.replace('models/', '');
                AI_CONFIG.fetchedModels[modelId] = {
                    id: modelId,
                    provider: 'gemini',
                    maxOutputTokens: m.outputTokenLimit || 8192,
                    maxInputTokens: m.inputTokenLimit || 32768,
                    temperature: m.temperature || 1.0,
                    topP: m.topP || 0.95,
                    topK: m.topK || 64,
                    supportsTemperature: true,
                    supportsJsonFormat: true
                };
            });

            console.log('[AI Config] Capacidades Gemini cacheadas:', Object.keys(AI_CONFIG.fetchedModels).length, 'modelos');

            return contentModels
                .map(m => ({
                    id: m.name.replace('models/', ''),
                    name: m.displayName || m.name.replace('models/', ''),
                    description: m.description ? m.description.substring(0, 60) : ''
                }))
                .sort((a, b) => a.id.localeCompare(b.id));
        }
        case 'claude': {
            const baseUrl = 'https://api.anthropic.com';
            const response = await fetch(`${baseUrl}/v1/models`, {
                headers: {
                    'x-api-key': apiKey,
                    'anthropic-version': '2023-06-01',
                    'Content-Type': 'application/json'
                }
            });
            if (!response.ok) throw new Error(`Claude API error (${response.status})`);
            const data = await response.json();
            const models = data.data || [];

            // Cachear capacidades de Claude
            models.forEach(m => {
                AI_CONFIG.fetchedModels[m.id] = {
                    id: m.id,
                    provider: 'claude',
                    tokenParam: 'max_tokens',
                    supportsTemperature: true,
                    supportsJsonFormat: false
                };
            });

            console.log('[AI Config] Capacidades Claude cacheadas:', Object.keys(AI_CONFIG.fetchedModels).length, 'modelos');

            return models
                .map(m => ({ id: m.id, name: m.display_name || m.id }))
                .sort((a, b) => a.id.localeCompare(b.id));
        }
        default:
            throw new Error(`Proveedor desconocido: ${provider}`);
    }
}

/**
 * Llena el dropdown de modelos con una lista de modelos
 */
function populateModelSelect(models, selectedModel) {
    const modelSelect = document.getElementById('aiModelSelect');
    const customModelGroup = document.getElementById('aiCustomModelGroup');
    if (!modelSelect) return;

    modelSelect.innerHTML = '';

    if (models.length === 0) {
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = '-- Carga los modelos primero --';
        placeholder.disabled = true;
        placeholder.selected = true;
        modelSelect.appendChild(placeholder);
        return;
    }

    models.forEach(model => {
        const option = document.createElement('option');
        option.value = model.id;
        const label = model.description
            ? `${model.name} - ${model.description}`
            : model.name;
        option.textContent = model.recommended ? `⭐ ${label}` : label;
        modelSelect.appendChild(option);
    });

    // Opción "Otro (personalizado)"
    const customOption = document.createElement('option');
    customOption.value = '__custom__';
    customOption.textContent = '✏️ Otro (personalizado)...';
    modelSelect.appendChild(customOption);

    // Seleccionar el modelo correcto
    if (selectedModel) {
        const exists = models.some(m => m.id === selectedModel);
        if (exists) {
            modelSelect.value = selectedModel;
            if (customModelGroup) customModelGroup.style.display = 'none';
        } else {
            modelSelect.value = '__custom__';
            if (customModelGroup) {
                customModelGroup.style.display = 'block';
                document.getElementById('aiCustomModel').value = selectedModel;
            }
        }
    } else {
        modelSelect.selectedIndex = 0;
        if (customModelGroup) customModelGroup.style.display = 'none';
    }

    // Listener para mostrar/ocultar input custom
    modelSelect.onchange = () => {
        if (customModelGroup) {
            customModelGroup.style.display = modelSelect.value === '__custom__' ? 'block' : 'none';
        }
    };
}

/**
 * Obtiene el modelo seleccionado (del dropdown o del input custom)
 */
function getSelectedModel() {
    const modelSelect = document.getElementById('aiModelSelect');
    if (!modelSelect) return '';
    if (modelSelect.value === '__custom__') {
        return (document.getElementById('aiCustomModel')?.value || '').trim();
    }
    return modelSelect.value;
}

async function loadAIConfiguration() {
    try {
        await loadAIConfig();  // Función de ai-config.js

        // Actualizar UI
        const enableAICheckbox = document.getElementById('enableAI');
        const aiProviderSelect = document.getElementById('aiProvider');
        const aiApiKeyInput = document.getElementById('aiApiKey');
        const aiConfigDetails = document.getElementById('aiConfigDetails');

        if (enableAICheckbox) {
            enableAICheckbox.checked = AI_CONFIG.enabled || false;
        }

        const provider = AI_CONFIG.provider || 'openai';
        if (aiProviderSelect) {
            aiProviderSelect.value = provider;
        }

        if (aiApiKeyInput) {
            aiApiKeyInput.value = AI_CONFIG.apiKey || '';
        }

        // Llenar dropdown con modelos del fallback (hardcoded) o vacío
        const fallbackModels = AI_CONFIG.availableModels[provider] || [];
        populateModelSelect(fallbackModels, AI_CONFIG.customModel || '');

        // Mostrar/ocultar detalles
        if (aiConfigDetails) {
            aiConfigDetails.style.display = AI_CONFIG.enabled ? 'block' : 'none';
        }

        console.log('[AI Config] Configuración cargada:', {
            enabled: AI_CONFIG.enabled,
            provider: provider,
            hasApiKey: !!AI_CONFIG.apiKey,
            customModel: AI_CONFIG.customModel
        });
    } catch (error) {
        console.error('[AI Config] Error cargando configuración:', error);
    }
}

// 2. Toggle de activación - Guardar automáticamente al cambiar
const enableAICheckbox = document.getElementById('enableAI');
if (enableAICheckbox) {
    enableAICheckbox.addEventListener('change', async (e) => {
        const enabled = e.target.checked;
        const aiConfigDetails = document.getElementById('aiConfigDetails');

        if (aiConfigDetails) {
            aiConfigDetails.style.display = enabled ? 'block' : 'none';
        }

        // Guardar automáticamente (igual que el botón de escaneo)
        AI_CONFIG.enabled = enabled;
        await saveAIConfig();

        // Notificar al content script
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0]) {
                chrome.tabs.sendMessage(tabs[0].id, {
                    action: 'updateAIConfig',
                    config: {
                        enabled: enabled,
                        provider: AI_CONFIG.provider,
                        apiKey: AI_CONFIG.apiKey,
                        customModel: AI_CONFIG.customModel || '',
                        fetchedModels: AI_CONFIG.fetchedModels || {}
                    }
                }).then(() => {
                    console.log('[AI Config] IA', enabled ? 'habilitada' : 'deshabilitada', '- Guardado automáticamente');
                }).catch(() => {
                    // Ignorar si content script no está disponible
                });
            }
        });

        console.log('[AI Config] IA', enabled ? 'habilitada' : 'deshabilitada');
    });
}

// 2.5. Cambio de proveedor - Reset modelo
const aiProviderSelect = document.getElementById('aiProvider');
if (aiProviderSelect) {
    aiProviderSelect.addEventListener('change', (e) => {
        const provider = e.target.value;
        // Llenar con modelos de fallback del nuevo proveedor
        const fallbackModels = AI_CONFIG.availableModels[provider] || [];
        populateModelSelect(fallbackModels, '');
        // Limpiar status
        const statusEl = document.getElementById('fetchModelsStatus');
        if (statusEl) statusEl.textContent = '';
        console.log('[AI Config] Proveedor cambiado a:', provider);
    });
}

// 2.6. Botón "Cargar modelos disponibles" - Consultar API
const fetchModelsBtn = document.getElementById('fetchModelsBtn');
if (fetchModelsBtn) {
    fetchModelsBtn.addEventListener('click', async () => {
        const statusEl = document.getElementById('fetchModelsStatus');
        const provider = document.getElementById('aiProvider').value;
        const apiKey = document.getElementById('aiApiKey').value;

        if (!apiKey) {
            if (statusEl) {
                statusEl.textContent = '⚠️ Primero ingresa tu API Key arriba';
                statusEl.style.color = '#e74c3c';
            }
            return;
        }

        // Estado de carga
        fetchModelsBtn.disabled = true;
        fetchModelsBtn.textContent = '⏳ Consultando API...';
        if (statusEl) {
            statusEl.textContent = 'Conectando con ' + provider + '...';
            statusEl.style.color = '#999';
        }

        try {
            const models = await fetchModelsFromAPI(provider, apiKey);

            if (models.length === 0) {
                throw new Error('No se encontraron modelos disponibles');
            }

            populateModelSelect(models, AI_CONFIG.customModel || '');

            if (statusEl) {
                statusEl.textContent = `✅ ${models.length} modelos encontrados`;
                statusEl.style.color = '#27ae60';
            }

            console.log(`[AI Config] ${models.length} modelos cargados desde API:`, models.map(m => m.id));
        } catch (error) {
            console.error('[AI Config] Error cargando modelos:', error);

            // Usar fallback hardcoded
            const fallbackModels = AI_CONFIG.availableModels[provider] || [];
            populateModelSelect(fallbackModels, AI_CONFIG.customModel || '');

            if (statusEl) {
                statusEl.textContent = `⚠️ ${error.message}. Usando lista predefinida.`;
                statusEl.style.color = '#e67e22';
            }
        } finally {
            fetchModelsBtn.disabled = false;
            fetchModelsBtn.textContent = '🔄 Cargar modelos disponibles';
        }
    });
}

// 3. Guardar configuración
const saveAIConfigBtn = document.getElementById('saveAIConfig');
if (saveAIConfigBtn) {
    saveAIConfigBtn.addEventListener('click', async () => {
        try {
            const enableAI = document.getElementById('enableAI').checked;
            const provider = document.getElementById('aiProvider').value;
            const apiKey = document.getElementById('aiApiKey').value;
            const customModel = getSelectedModel();

            // Validar que si está habilitado, tenga API key
            if (enableAI && !apiKey) {
                showStatus('⚠️ Debes ingresar una API key para habilitar la IA', 'error');
                return;
            }

            // Actualizar configuración
            AI_CONFIG.enabled = enableAI;
            AI_CONFIG.provider = provider;
            AI_CONFIG.apiKey = apiKey;
            AI_CONFIG.customModel = customModel;

            // Guardar
            await saveAIConfig();

            // Notificar al content script para que recargue la configuración
            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                if (tabs[0]) {
                    chrome.tabs.sendMessage(tabs[0].id, {
                        action: 'updateAIConfig',
                        config: {
                            enabled: enableAI,
                            provider: provider,
                            apiKey: apiKey,
                            customModel: customModel,
                            fetchedModels: AI_CONFIG.fetchedModels || {}
                        }
                    }).then(() => {
                        console.log('[AI Config] Configuración enviada al content script');
                    }).catch((error) => {
                        console.warn('[AI Config] Content script no disponible:', error);
                    });
                }
            });

            const modelName = customModel || AI_CONFIG.models[provider];
            showStatus(`✅ Configuración de IA guardada (modelo: ${modelName})`, 'success');

            console.log('[AI Config] Configuración guardada:', {
                enabled: enableAI,
                provider: provider,
                customModel: customModel
            });
        } catch (error) {
            console.error('[AI Config] Error guardando configuración:', error);
            showStatus('❌ Error al guardar configuración', 'error');
        }
    });
}

// 4. Probar conexión
const testAIConfigBtn = document.getElementById('testAIConfig');
if (testAIConfigBtn) {
    testAIConfigBtn.addEventListener('click', async () => {
        const resultDiv = document.getElementById('aiTestResult');
        if (!resultDiv) return;

        resultDiv.style.display = 'block';
        resultDiv.className = 'ai-test-result';
        resultDiv.textContent = '🔄 Probando conexión...';

        try {
            // Actualizar config temporal para la prueba
            AI_CONFIG.enabled = true;
            AI_CONFIG.provider = document.getElementById('aiProvider').value;
            AI_CONFIG.apiKey = document.getElementById('aiApiKey').value;
            AI_CONFIG.customModel = getSelectedModel();

            if (!AI_CONFIG.apiKey) {
                throw new Error('Debes ingresar una API key');
            }

            const modelUsed = AI_CONFIG.customModel || AI_CONFIG.models[AI_CONFIG.provider];

            // Probar con un valor de ejemplo
            const testResult = await validateWithAI('test_example_123', {
                name: 'Test_Pattern',
                description: 'Prueba de conexión',
                severity: 'low'
            });

            resultDiv.className = 'ai-test-result success';
            resultDiv.textContent = `✅ Conexión exitosa! Modelo: ${modelUsed} | Clasificación: ${testResult.isReal ? 'REAL' : 'PLACEHOLDER'} (Confianza: ${(testResult.confidence * 100).toFixed(0)}%)`;

            console.log('[AI Config] Prueba exitosa:', testResult);
        } catch (error) {
            resultDiv.className = 'ai-test-result error';
            resultDiv.textContent = `❌ Error: ${error.message}`;
            console.error('[AI Config] Error en prueba:', error);
        }
    });
}

// 5. Toggle visibilidad de API key
const toggleApiKeyVisibilityBtn = document.getElementById('toggleApiKeyVisibility');
if (toggleApiKeyVisibilityBtn) {
    toggleApiKeyVisibilityBtn.addEventListener('click', () => {
        const input = document.getElementById('aiApiKey');
        if (input) {
            input.type = input.type === 'password' ? 'text' : 'password';
        }
    });
}

// 6. Actualizar estadísticas en la UI
async function updateAIStats() {
    try {
        // Cargar desde storage para obtener las estadísticas más recientes
        const result = await chrome.storage.local.get('aiConfig');
        if (!result.aiConfig || !result.aiConfig.stats) {
            console.log('[AI Stats] No hay estadísticas disponibles');
            return;
        }

        const stats = result.aiConfig.stats;

        const totalEl = document.getElementById('aiTotalValidations');
        const realEl = document.getElementById('aiRealSecrets');
        const placeholdersEl = document.getElementById('aiPlaceholders');
        const errorsEl = document.getElementById('aiErrors');

        if (totalEl) totalEl.textContent = stats.totalValidations || 0;
        if (realEl) realEl.textContent = stats.realSecrets || 0;
        if (placeholdersEl) placeholdersEl.textContent = stats.placeholders || 0;
        if (errorsEl) errorsEl.textContent = stats.errors || 0;

        console.log('[AI Stats] Estadísticas actualizadas:', stats);
    } catch (error) {
        console.error('[AI Stats] Error actualizando estadísticas:', error);
    }
}

// 7. Resetear estadísticas
const resetAIStatsBtn = document.getElementById('resetAIStats');
if (resetAIStatsBtn) {
    resetAIStatsBtn.addEventListener('click', () => {
        if (confirm('¿Estás seguro de que quieres resetear las estadísticas de IA?')) {
            resetAIStats();  // Función de ai-config.js
            updateAIStats(); // Actualizar UI
            showStatus('📊 Estadísticas de IA reseteadas', 'success');
            console.log('[AI Config] Estadísticas reseteadas');
        }
    });
}

// Inicializar configuración de IA al cargar
loadAIConfiguration().then(() => {
    // Actualizar estadísticas después de cargar config
    updateAIStats();
});

// Actualizar estadísticas periódicamente (cada 2 segundos)
setInterval(() => {
    updateAIStats();  // Actualizar siempre para mostrar cambios en tiempo real
}, 2000);
