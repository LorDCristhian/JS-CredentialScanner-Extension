// Content script: Escaneo continuo de archivos JS en la página web

console.log('[JS-CredentialScanner] Content script cargado');

let isScanning = false;
let ignoreCrossDomain = true;
let observer = null;
let allResults = [];
let scannedUrls = new Set();
let currentDomain = new URL(window.location.href).origin;
console.log('[JS-CredentialScanner] Dominio actual:', currentDomain);
let patternsConfig = {};

// Inicializar al cargar la página
window.addEventListener('load', () => {

    // Cargar configuración guardada (incluyendo AI)
    chrome.storage.local.get(['lastScan', 'scanningActive', 'ignoreCrossDomain', 'patternsConfig', 'aiConfig'], (data) => {
        ignoreCrossDomain = data.ignoreCrossDomain !== undefined ? data.ignoreCrossDomain : true;
        patternsConfig = data.patternsConfig || {};

        // Cargar configuración de IA
        if (data.aiConfig) {
            Object.assign(AI_CONFIG, data.aiConfig);
            console.log('[JS-CredentialScanner] AI Config cargada:', {
                enabled: AI_CONFIG.enabled,
                provider: AI_CONFIG.provider,
                hasApiKey: !!AI_CONFIG.apiKey
            });
        }

        // Cargar custom patterns si existen
        loadCustomPatterns();

        // Si el escaneo está activo, verificar si esta es la pestaña objetivo
        if (data.scanningActive && data.lastScan && data.lastScan.targetTabId) {
            console.log('[JS-CredentialScanner] lastScan data:', {
                hasResults: !!data.lastScan.results,
                resultsLength: data.lastScan.results?.length,
                hasScannedUrls: !!data.lastScan.scannedUrls,
                scannedUrlsLength: data.lastScan.scannedUrls?.length
            });

            // Obtener el ID de esta pestaña
            chrome.runtime.sendMessage({ action: 'getTabId' }, (response) => {
                if (response && response.tabId === data.lastScan.targetTabId) {
                    console.log('[JS-CredentialScanner] Esta es la pestaña objetivo, continuando escaneo...');

                    // Cargar resultados acumulados del background antes de continuar
                    if (data.lastScan.results && data.lastScan.scannedUrls) {
                        // Restaurar resultados acumulados
                        allResults = data.lastScan.results || [];
                        scannedUrls = new Set(data.lastScan.scannedUrls || []);
                        console.log(`[JS-CredentialScanner] Restaurados ${allResults.length} hallazgos y ${scannedUrls.size} scripts del background`);
                    }

                    // Continuar escaneando en esta pestaña (la página se recargó/navegó)
                    isScanning = false; // Reset local flag
                    startContinuousScanning(false); // false = no resetear resultados ya restaurados
                }
            });
        }
    });
});

// Listener para mensajes del popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'startScanning') {
        console.log('[JS-CredentialScanner] Iniciando escaneo continuo...');
        ignoreCrossDomain = request.ignoreCrossDomain !== undefined ? request.ignoreCrossDomain : true;
        startContinuousScanning();
        sendResponse({ success: true, status: 'scanning' });
        return true;
    }

    if (request.action === 'stopScanning') {
        console.log('[JS-CredentialScanner] Deteniendo escaneo...');
        stopContinuousScanning();
        sendResponse({ success: true, status: 'stopped' });
        return true;
    }

    if (request.action === 'getStatus') {
        sendResponse({
            isScanning: isScanning,
            resultsCount: allResults.length,
            scannedScripts: scannedUrls.size
        });
        return true;
    }

    if (request.action === 'updateSettings') {
        ignoreCrossDomain = request.ignoreCrossDomain;
        console.log('[JS-CredentialScanner] Configuración actualizada:', { ignoreCrossDomain });
        sendResponse({ success: true });
        return true;
    }

    if (request.action === 'updatePatterns') {
        patternsConfig = request.patternsConfig || {};
        // Reload custom patterns if needed
        loadCustomPatterns();
        console.log('[JS-CredentialScanner] Configuración de patrones actualizada desde popup');
        sendResponse({ success: true });
        return true;
    }

    if (request.action === 'updateAIConfig') {
        // Actualizar configuración de IA en tiempo real
        if (request.config) {
            AI_CONFIG.enabled = request.config.enabled;
            AI_CONFIG.provider = request.config.provider;
            AI_CONFIG.apiKey = request.config.apiKey;
            AI_CONFIG.customModel = request.config.customModel || '';
            AI_CONFIG.fetchedModels = request.config.fetchedModels || {};

            console.log('[JS-CredentialScanner] AI Config actualizada:', {
                enabled: AI_CONFIG.enabled,
                provider: AI_CONFIG.provider,
                hasApiKey: !!AI_CONFIG.apiKey,
                customModel: AI_CONFIG.customModel,
                fetchedModels: Object.keys(AI_CONFIG.fetchedModels).length
            });
        }
        sendResponse({ success: true });
        return true;
    }
});

// Iniciar escaneo continuo
function startContinuousScanning(reset = true) {
    if (isScanning) {
        console.log('[JS-CredentialScanner] El escaneo ya está en curso');
        return;
    }

    isScanning = true;

    // Solo resetear si es un nuevo escaneo, no cuando se continúa en la misma pestaña
    if (reset) {
        allResults = [];
        scannedUrls = new Set();
        console.log('[JS-CredentialScanner] Iniciando nuevo escaneo (reseteando resultados)');
    } else {
        console.log('[JS-CredentialScanner] Continuando escaneo existente (preservando resultados)');
    }

    // Escaneo inicial de todos los scripts existentes
    performInitialScan();

    // Configurar MutationObserver para detectar nuevos scripts
    setupMutationObserver();

    // Notificar al popup
    notifyPopup();
}

// Detener escaneo continuo
function stopContinuousScanning() {
    isScanning = false;

    // Desconectar observer
    if (observer) {
        observer.disconnect();
        observer = null;
    }

    console.log('[JS-CredentialScanner] Escaneo detenido');

    // Notificar al popup
    notifyPopup();
}

// Verificar si una URL apunta a un archivo JavaScript (por extensión)
function isJavaScriptUrl(url) {
    try {
        const pathname = new URL(url).pathname.toLowerCase();
        return pathname.endsWith('.js') || pathname.endsWith('.mjs') || pathname.endsWith('.cjs');
    } catch {
        return false;
    }
}

// Verificar si el Content-Type de la respuesta es JavaScript
function isJavaScriptResponse(response) {
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    return contentType.includes('javascript') || contentType.includes('ecmascript');
}

// Escaneo inicial de la página
async function performInitialScan() {
    console.log('[JS-CredentialScanner] Realizando escaneo inicial de archivos JS externos...');

    // Escanear SOLO scripts externos (.js files)
    const externalScripts = document.querySelectorAll('script[src]');
    for (const script of externalScripts) {
        const url = script.src;
        if (url && !scannedUrls.has(url)) {
            // Verificar dominio si está habilitado el filtro
            if (ignoreCrossDomain && !isSameDomain(url)) {
                console.log(`[JS-CredentialScanner] Ignorando script externo: ${url}`);
                continue;
            }
            // Abort if scanning has been stopped
            if (!isScanning) {
                console.log('[JS-CredentialScanner] Escaneo detenido antes de procesar script externo');
                return;
            }
            scannedUrls.add(url);
            try {
                const response = await fetch(url);
                // Verificar que sea realmente JavaScript (por URL o Content-Type)
                if (!isJavaScriptUrl(url) && !isJavaScriptResponse(response)) {
                    console.log(`[JS-CredentialScanner] Ignorando (no es JS): ${url}`);
                    continue;
                }
                const content = await response.text();
                const findings = await scanContent(content, url, 'external-js');
                if (findings.length > 0) {
                    allResults.push(...findings);
                }
                // Notificar después de cada archivo para actualizar la vista
                notifyPopup();
            } catch (error) {
                console.warn(`[JS-CredentialScanner] No se pudo cargar: ${url}`, error);
            }
        }
    }

    console.log(`[JS-CredentialScanner] Escaneo inicial completo. ${allResults.length} hallazgos encontrados en ${scannedUrls.size} archivos JS.`);
    notifyPopup();
}

// Configurar MutationObserver para detectar cambios dinámicos
function setupMutationObserver() {
    observer = new MutationObserver((mutations) => {
        if (!isScanning) return;

        mutations.forEach((mutation) => {
            // Detectar nuevos nodos agregados
            mutation.addedNodes.forEach((node) => {
                // Script tag agregado con src (solo archivos JS externos)
                if (node.nodeName === 'SCRIPT' && node.src) {
                    handleNewScript(node);
                }

                // Buscar scripts externos dentro de elementos agregados
                if (node.querySelectorAll) {
                    const scripts = node.querySelectorAll('script[src]');
                    scripts.forEach(handleNewScript);
                }
            });
        });
    });

    // Observar todo el documento - solo childList
    observer.observe(document.documentElement, {
        childList: true,
        subtree: true
    });

    console.log('[JS-CredentialScanner] MutationObserver configurado para detectar archivos .js dinámicos');
}

// Manejar nuevo script detectado
async function handleNewScript(scriptElement) {
    // Solo procesar scripts externos (.js files)
    if (!scriptElement.src) return;

    const url = scriptElement.src;

    if (scannedUrls.has(url)) return;

    // Verificar dominio
    if (ignoreCrossDomain && !isSameDomain(url)) {
        console.log(`[JS-CredentialScanner] Ignorando script dinámico externo: ${url}`);
        return;
    }
    // Abort if scanning has been stopped
    if (!isScanning) {
        console.log('[JS-CredentialScanner] Escaneo detenido antes de procesar script dinámico');
        return;
    }
    scannedUrls.add(url);
    console.log(`[JS-CredentialScanner] Nuevo archivo .js detectado: ${url}`);

    try {
        const response = await fetch(url);
        // Verificar que sea realmente JavaScript (por URL o Content-Type)
        if (!isJavaScriptUrl(url) && !isJavaScriptResponse(response)) {
            console.log(`[JS-CredentialScanner] Ignorando dinámico (no es JS): ${url}`);
            return;
        }
        const content = await response.text();
        const findings = await scanContent(content, url, 'dynamic-js');
        if (findings.length > 0) {
            allResults.push(...findings);
            notifyPopup();
        }
    } catch (error) {
        console.warn(`[JS-CredentialScanner] Error al cargar .js dinámico: ${url}`, error);
    }
}

// Función removida - solo escaneamos archivos .js externos

// Extraer dominio raíz (ej: "www.bbva.pe" → "bbva.pe")
function getRootDomain(hostname) {
    const parts = hostname.split('.');
    // Manejar dominios con TLD compuesto (co.uk, com.pe, etc.)
    if (parts.length >= 3 && parts[parts.length - 2].length <= 3) {
        return parts.slice(-3).join('.');  // "bbva.com.pe" o "bbva.co.uk"
    }
    return parts.slice(-2).join('.');      // "bbva.pe" o "google.com"
}

// Verificar si una URL pertenece al mismo dominio raíz (incluye subdominios)
function isSameDomain(url) {
    try {
        const urlHostname = new URL(url).hostname;
        const pageHostname = new URL(currentDomain).hostname;
        return getRootDomain(urlHostname) === getRootDomain(pageHostname);
    } catch (e) {
        return false;
    }
}

// Cargar patrones personalizados desde storage
function loadCustomPatterns() {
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
                console.error(`[JS-CredentialScanner] Error cargando patrón custom ${name}:`, e);
            }
        }
    });
}

// Obtener solo patrones activos
function getActivePatterns() {
    return CREDENTIAL_PATTERNS.filter(pattern => {
        const config = patternsConfig[pattern.name];
        // Si no hay config, asumir habilitado (default)
        if (!config) return true;
        // Respetar configuración de habilitación
        return config.enabled !== false;
    });
}

// ==================== CONSTANTES COMPARTIDAS ====================

// C2: Firmas de imágenes en Base64 (compartidas entre validadores)
const IMAGE_SIGNATURES = [
    /^iVBORw0KGgo/,    // PNG
    /^\/9j\//,          // JPEG
    /^R0lGOD/,          // GIF
    /^UklGR/,           // WebP
    /^Qk/,              // BMP
    /^PHN2Zy/,          // <svg>
    /^PHN2ZwoJ/,        // <svg\n\t
    /^PHN2ZyB/,         // <svg + espacio
    /^PD94bWwg/         // <?xml
];

/**
 * Verifica si un valor Base64 es una imagen
 */
function isImageSignature(valor) {
    return IMAGE_SIGNATURES.some(sig => sig.test(valor));
}

// ==================== FUNCIONES DE VALIDACIÓN ====================
// B3: Funciones definidas aquí (content.js) son las que se usan en el escaneo.
// entropy-utils.js solo se usa en popup.html para testing.

/**
 * Validador para Base64 sospechoso
 */
function validateBase64Text(valor) {
    if (isImageSignature(valor)) {
        return { esValido: false, razon: 'image_data' };
    }

    if (valor.includes('data:image/')) {
        return { esValido: false, razon: 'data_url' };
    }

    try {
        const decoded = atob(valor);

        if (/^[a-zA-Z0-9\s.,!?-]+$/.test(decoded) && decoded.length < 50) {
            return { esValido: false, razon: 'readable_text' };
        }

        const commonWords = ['hello', 'world', 'test', 'example', 'demo'];
        if (commonWords.some(word => decoded.toLowerCase().includes(word))) {
            return { esValido: false, razon: 'common_words' };
        }

        const decodedEntropy = calculateEntropy(decoded);
        if (decodedEntropy < 3.0) {
            return { esValido: false, razon: 'low_decoded_entropy' };
        }
    } catch (e) {
        return { esValido: false, razon: 'invalid_base64' };
    }

    return { esValido: true, confianza: 'medium', razon: 'suspicious_base64' };
}

/**
 * Validador para AWS Session Token
 * Solo excluye imágenes
 */
function validateAWSSessionToken(valor) {
    if (isImageSignature(valor)) {
        return { esValido: false, razon: 'image_data' };
    }
    return { esValido: true, confianza: 'medium' };
}

// ==================== FUNCIONES DE FILTRADO ANTI FALSOS POSITIVOS ====================

/**
 * R2: Detecta si un valor es un placeholder, no una credencial real
 */
function isPlaceholderValue(valor) {
    const lowerVal = valor.toLowerCase();

    // Patrones de placeholder comunes
    const placeholderPatterns = [
        /^your[_-]/i,
        /^insert[_-]/i,
        /^replace[_-]/i,
        /^change[_-]?me/i,
        /^todo/i,
        /^fixme/i,
        /^example/i,
        /^sample/i,
        /^placeholder/i,
        /^enter[_-]/i,
        /^put[_-]your/i,
        /^add[_-]your/i,
        /^set[_-]your/i,
        /^fill[_-]in/i,
        /^\*{3,}$/,             // ******* (asteriscos)
        /^x{4,}$/i,            // xxxxxxxx
        /^\.{4,}$/,            // ........
        /^_{4,}$/,             // ________
    ];

    // Verificar patrones de placeholder
    for (const pattern of placeholderPatterns) {
        if (pattern.test(valor)) return true;
    }

    // Referencias a variables de entorno
    if (/^\$\{.+\}$/.test(valor)) return true;          // ${PASSWORD}
    if (/^\{\{.+\}\}$/.test(valor)) return true;        // {{PASSWORD}}
    if (/^process\.env\./i.test(valor)) return true;     // process.env.PASSWORD
    if (/^os\.environ/i.test(valor)) return true;        // os.environ['PASSWORD']
    if (/^env\[/i.test(valor)) return true;              // env['PASSWORD']
    if (/^vault:\/\//i.test(valor)) return true;         // vault://secret/path
    if (/^<.*>$/.test(valor)) return true;               // <your-password-here>

    // Valores genéricos de documentación
    const genericValues = [
        'your_password_here', 'your-password-here', 'your_password',
        'insert_password', 'password_here', 'my_password',
        'secret_here', 'your_secret', 'my_secret',
        'none', 'null', 'undefined', 'empty', 'n/a',
    ];
    if (genericValues.includes(lowerVal)) return true;

    return false;
}

/**
 * R4: Detecta si el match está dentro de un comentario de código
 * B1: Corregido para no confundir https:// con comentarios //
 */
function isInCommentContext(content, matchIndex) {
    // Buscar el inicio de la línea que contiene el match
    const lineStart = content.lastIndexOf('\n', matchIndex) + 1;
    const lineContent = content.substring(lineStart, matchIndex);

    // Comentario de una línea: // (pero NO https:// ni http://)
    // Busca // que NO esté precedido por : (para excluir URLs)
    if (/(?:^|[^:])\/{2}/.test(lineContent)) {
        return true;
    }

    // Comentario con # (solo al inicio de la línea, con espacios opcionales)
    if (/^\s*#/.test(lineContent)) {
        return true;
    }

    // Verificar si está dentro de un comentario de bloque /* */
    const beforeMatch = content.substring(Math.max(0, matchIndex - 500), matchIndex);
    const lastBlockOpen = beforeMatch.lastIndexOf('/*');
    const lastBlockClose = beforeMatch.lastIndexOf('*/');
    if (lastBlockOpen > lastBlockClose) {
        return true;
    }

    return false;
}

// ==================== FUNCIÓN DE ESCANEO CON VALIDACIÓN ====================

/**
 * Función para escanear contenido con los patrones y validación
 * Ahora incluye validación con IA opcional (Fase 4)
 */
async function scanContent(content, source, type) {
    const findings = [];
    const seenMatches = new Set();
    const aiPromises = []; // Acumular promesas de IA para await al final

    const activePatterns = getActivePatterns();

    for (const pattern of activePatterns) {
        const matches = content.matchAll(pattern.pattern);

        for (const match of matches) {
            // ═══════════════════════════════════════════════════════
            // FASE 1: DETECCIÓN CON REGEX
            // ═══════════════════════════════════════════════════════

            // Extraer el valor a validar según captureGroup
            const valor = pattern.captureGroup && match[pattern.captureGroup]
                ? match[pattern.captureGroup]
                : match[0];

            // R5: Deduplicar por valor + source (sin pattern.name para evitar duplicados entre patrones)
            const dedupeKey = `${valor}:${source}`;

            if (seenMatches.has(dedupeKey)) {
                continue;
            }

            // ═══════════════════════════════════════════════════════
            // FASE 1.5: FILTROS ANTI FALSOS POSITIVOS
            // ═══════════════════════════════════════════════════════

            // R2: Filtrar placeholders (solo para patrones de password/secret)
            if (/password|passwd|pwd|pass|secret/i.test(pattern.name)) {
                if (isPlaceholderValue(valor)) {
                    console.log(`%c❌ DESCARTADO [Placeholder] ${pattern.name}: "${valor.substring(0, 40)}"`, 'color: #ff4444; font-weight: bold');
                    seenMatches.add(dedupeKey);
                    continue;
                }
            }

            // R4: Filtrar matches dentro de comentarios
            if (match.index !== undefined && isInCommentContext(content, match.index)) {
                console.log(`%c❌ DESCARTADO [Comentario] ${pattern.name}: "${valor.substring(0, 40)}"`, 'color: #ff4444; font-weight: bold');
                seenMatches.add(dedupeKey);
                continue;
            }

            // ═══════════════════════════════════════════════════════
            // FASE 2: VALIDACIÓN DE ENTROPÍA
            // ═══════════════════════════════════════════════════════

            if (pattern.useEntropy && pattern.minEntropy !== undefined) {
                // Para patrones con customValidator, la entropía se valida dentro del validador
                if (!pattern.customValidator) {
                    const entropy = calculateEntropy(valor);
                    if (entropy < pattern.minEntropy) {
                        console.log(`%c❌ DESCARTADO [Entropía baja: ${entropy.toFixed(2)} < ${pattern.minEntropy}] ${pattern.name}: "${valor.substring(0, 40)}"`, 'color: #ff4444');
                        continue;
                    }
                }
            }

            // ═══════════════════════════════════════════════════════
            // FASE 3: VALIDACIÓN CUSTOM
            // ═══════════════════════════════════════════════════════

            let isValid = true;
            let validationInfo = null;

            if (pattern.customValidator) {
                if (pattern.name === 'Password_Default_Temporary') {
                    validationInfo = validateDefaultPassword(valor);
                    isValid = validationInfo.esValido;
                }
                else if (pattern.name === 'Base64_Text') {
                    // Primero validar entropía
                    if (pattern.useEntropy && pattern.minEntropy) {
                        const entropy = calculateEntropy(valor);
                        if (entropy < pattern.minEntropy) {
                            continue;
                        }
                    }
                    // Luego validador custom
                    validationInfo = validateBase64Text(valor);
                    isValid = validationInfo.esValido;
                }
                else if (pattern.name === 'AWS_Session_Token') {
                    // Primero validar entropía
                    if (pattern.useEntropy && pattern.minEntropy) {
                        const entropy = calculateEntropy(valor);
                        if (entropy < pattern.minEntropy) {
                            continue;
                        }
                    }
                    // Luego validador custom (solo excluye imágenes)
                    validationInfo = validateAWSSessionToken(valor);
                    isValid = validationInfo.esValido;
                }

                if (!isValid) {
                    console.log(`%c❌ DESCARTADO [Validador custom] ${pattern.name}: "${valor.substring(0, 40)}"`, 'color: #ff4444');
                    continue;
                }
            }

            // ═══════════════════════════════════════════════════════
            // DECISIÓN: ¿Necesita validación con IA?
            // ═══════════════════════════════════════════════════════

            let aiResult = null;
            let confidence = 'unknown';

            // Alta confianza: Patrones sin useEntropy ni customValidator
            const isHighConfidence = !pattern.useEntropy && !pattern.customValidator;

            if (isHighConfidence) {
                // ✅ ALTA CONFIANZA → Reportar directamente sin IA
                confidence = 'high';
                console.log(`%c✅ HALLAZGO [Alta confianza] ${pattern.name}: "${valor.substring(0, 50)}"`, 'color: #00cc44; font-weight: bold');
                reportFinding(pattern, valor, source, type, match, content, confidence, null);

            } else if (AI_CONFIG && AI_CONFIG.enabled) {
                // FASE 4: VALIDACIÓN CON IA
                console.log(`%c🤖 VALIDANDO CON IA ${pattern.name}: "${valor.substring(0, 40)}"`, 'color: #ffaa00; font-weight: bold');

                const capturedPattern = pattern;
                const capturedValor = valor;
                const capturedMatch = match;

                const aiPromise = validateWithAI(capturedValor, capturedPattern).then(aiResult => {
                    if (aiResult.isReal) {
                        console.log(`%c✅ HALLAZGO [IA confirmó REAL] ${capturedPattern.name}: "${capturedValor.substring(0, 50)}"`, 'color: #00cc44; font-weight: bold');
                        reportFinding(capturedPattern, capturedValor, source, type, capturedMatch, content, 'ai_validated', aiResult);
                    } else {
                        console.log(`%c❌ DESCARTADO [IA: placeholder] ${capturedPattern.name}: "${capturedValor.substring(0, 50)}"`, 'color: #ff4444; font-weight: bold');
                    }
                }).catch(error => {
                    console.error('❌ Error en validación IA:', error);
                    reportFinding(capturedPattern, capturedValor, source, type, capturedMatch, content, 'medium', null);
                });

                aiPromises.push(aiPromise);
                continue;

            } else {
                // IA deshabilitada → Reportar todo lo que pasó Fases 1-3
                confidence = 'medium';
                console.log(`%c✅ HALLAZGO [Sin IA] ${pattern.name}: "${valor.substring(0, 50)}"`, 'color: #00cc44; font-weight: bold');
                reportFinding(pattern, valor, source, type, match, content, confidence, null);
            }
        }
    }

    // Esperar a que todas las validaciones de IA terminen antes de retornar
    if (aiPromises.length > 0) {
        console.log(`[AI Debug] Esperando ${aiPromises.length} validaciones de IA...`);
        await Promise.allSettled(aiPromises);
        console.log(`[AI Debug] Todas las validaciones de IA completadas`);
        // Notificar al popup con los resultados finales
        notifyPopup();
    }

    return findings;
}

// B2: Función auxiliar para reportar hallazgos (deduplicación corregida)
function reportFinding(pattern, valor, source, type, match, content, confidence, aiResult) {
    // B2: Usar el mismo formato de clave que scanContent: valor:source
    const dedupeKey = `${valor}:${source}`;
    const existingKeys = new Set(allResults.map(r => `${r.match}:${r.source}`));

    if (existingKeys.has(dedupeKey)) {
        return; // Ya reportado
    }

    const lines = content.substring(0, match.index).split('\n');
    const lineNumber = lines.length;

    const config = patternsConfig[pattern.name] || {};
    const severity = config.severity || pattern.severity;

    const finding = {
        pattern: pattern.name,
        severity: severity,
        description: pattern.description,
        match: valor,
        source: source,
        sourceType: type,
        lineNumber: lineNumber,
        timestamp: new Date().toISOString(),
        confidence: confidence
    };

    if (aiResult) {
        finding.aiValidated = true;
        finding.aiConfidence = aiResult.confidence;
        finding.aiReasoning = aiResult.reasoning;
        finding.aiProvider = aiResult.provider;
    } else {
        finding.aiValidated = false;
    }

    allResults.push(finding);

    // Enviar actualización inmediata al background
    sendResultsToBackground();
}

// Alias para enviar resultados inmediatamente
const sendResultsToBackground = () => notifyPopup();

// Notificar al popup sobre cambios (ahora vía background)
function notifyPopup() {
    // Crear lista de TODOS los archivos JS escaneados (con o sin hallazgos)
    const jsFilesList = Array.from(scannedUrls).map(url => {
        const fileResults = allResults.filter(r => r.source === url);
        return {
            url: url,
            findingsCount: fileResults.length,
            criticalCount: fileResults.filter(r => r.severity === 'critical').length,
            highCount: fileResults.filter(r => r.severity === 'high').length,
            mediumCount: fileResults.filter(r => r.severity === 'medium').length
        };
    });

    // Optimizar resultados para evitar quota exceeded
    // Truncar strings largos para reducir tamaño
    const optimizedResults = allResults.map(r => ({
        pattern: r.pattern,
        severity: r.severity,
        description: r.description,
        match: r.match.substring(0, 200), // Limitar a 200 caracteres
        source: r.source,
        sourceType: r.sourceType,
        lineNumber: r.lineNumber,
        timestamp: r.timestamp,
        confidence: r.confidence,
        // Campos de IA
        aiValidated: r.aiValidated,
        aiConfidence: r.aiConfidence,
        aiReasoning: r.aiReasoning ? r.aiReasoning.substring(0, 200) : undefined, // Truncar reasoning
        aiProvider: r.aiProvider
    }));

    console.log(`[JS-CredentialScanner] Enviando resultados al background: ${scannedUrls.size} archivos JS, ${allResults.length} hallazgos`);

    // Enviar mensaje al background para agregación
    chrome.runtime.sendMessage({
        action: 'pageScanResults',
        data: {
            results: optimizedResults,
            jsFiles: jsFilesList,
            resultsCount: allResults.length,
            scannedScripts: scannedUrls.size,
            isScanning: isScanning
        }
    }).catch(() => {
        // Background no listo o error de conexión
        console.log('[JS-CredentialScanner] No se pudo contactar al background script');
    });
}
