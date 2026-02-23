/**
 * Configuración de validación con IA
 * Permite al usuario habilitar validación inteligente para reducir falsos positivos
 */

const AI_CONFIG = {
    // Estado de activación
    enabled: false,  // Por defecto deshabilitado

    // Proveedor de IA
    provider: 'openai',  // 'openai', 'gemini', 'claude'

    // Configuración de API
    apiKey: '',

    // Modelo personalizado (si se establece, sobreescribe el modelo por defecto del proveedor)
    customModel: '',

    // Cache de modelos obtenidos de la API con sus capacidades
    // Se llena al presionar "Cargar modelos" en el popup
    fetchedModels: {},  // { 'model-id': { id, supportsTemperature, supportsJsonFormat, tokenParam, ... } }

    // Modelos por defecto por proveedor
    models: {
        openai: 'gpt-4o-mini',      // Económico y rápido
        gemini: 'gemini-1.5-flash',  // Google
        claude: 'claude-3-haiku'     // Anthropic
    },

    // Lista completa de modelos disponibles por proveedor
    availableModels: {
        openai: [
            { id: 'gpt-4o-mini', name: 'GPT-4o Mini', description: 'Económico y rápido', recommended: true },
            { id: 'gpt-4o', name: 'GPT-4o', description: 'Más capaz, mayor costo' },
            { id: 'gpt-4-turbo', name: 'GPT-4 Turbo', description: 'Alta capacidad' },
            { id: 'gpt-4', name: 'GPT-4', description: 'Modelo base GPT-4' },
            { id: 'gpt-3.5-turbo', name: 'GPT-3.5 Turbo', description: 'Rápido y económico' },
            { id: 'o1-mini', name: 'o1 Mini', description: 'Razonamiento avanzado' },
            { id: 'o1-preview', name: 'o1 Preview', description: 'Razonamiento avanzado (preview)' }
        ],
        gemini: [
            { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', description: 'Rápido y económico', recommended: true },
            { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', description: 'Última gen, equilibrio costo/calidad' },
            { id: 'gemini-2.5-flash-lite-preview-06-17', name: 'Gemini 2.5 Flash Lite', description: 'Ultra económico, alto volumen' },
            { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', description: 'Máxima capacidad, razonamiento avanzado' },
            { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash', description: 'Generación anterior, estable' },
            { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro', description: 'Generación anterior, alta capacidad' }
        ],
        claude: [
            { id: 'claude-3-haiku-20240307', name: 'Claude 3 Haiku', description: 'Rápido y económico', recommended: true },
            { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', description: 'Haiku mejorado' },
            { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet', description: 'Equilibrio costo/calidad' },
            { id: 'claude-3-opus-20240229', name: 'Claude 3 Opus', description: 'Máxima capacidad' },
            { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', description: 'Última generación' },
            { id: 'claude-opus-4-20250514', name: 'Claude Opus 4', description: 'Máxima capacidad, última gen' }
        ]
    },

    // Endpoints de API
    endpoints: {
        openai: 'https://api.openai.com/v1/chat/completions',
        gemini: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent',
        claude: 'https://api.anthropic.com/v1/messages'
    },

    // Configuración de respuesta
    maxTokens: 200,
    temperature: 0.1,  // Muy determinista

    // Estadísticas
    stats: {
        totalValidations: 0,
        realSecrets: 0,
        placeholders: 0,
        errors: 0
    }
};

/**
 * Guarda la configuración en storage
 */
async function saveAIConfig() {
    try {
        await chrome.storage.local.set({ aiConfig: AI_CONFIG });
        console.log('✅ AI config saved');
    } catch (error) {
        console.error('❌ Error saving AI config:', error);
    }
}

/**
 * C3: Versión con debounce para evitar escrituras excesivas durante escaneo
 */
let _saveTimeout = null;
function saveAIConfigDebounced() {
    if (_saveTimeout) clearTimeout(_saveTimeout);
    _saveTimeout = setTimeout(() => {
        saveAIConfig();
        _saveTimeout = null;
    }, 2000);
}

/**
 * Carga la configuración desde storage
 */
async function loadAIConfig() {
    try {
        const result = await chrome.storage.local.get('aiConfig');
        if (result.aiConfig) {
            Object.assign(AI_CONFIG, result.aiConfig);
            console.log('✅ AI config loaded');
        }
    } catch (error) {
        console.error('❌ Error loading AI config:', error);
    }
}

/**
 * Resetea las estadísticas
 */
function resetAIStats() {
    AI_CONFIG.stats = {
        totalValidations: 0,
        realSecrets: 0,
        placeholders: 0,
        errors: 0
    };
    saveAIConfig();
}

// Exportar para uso en otros scripts
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AI_CONFIG, saveAIConfig, loadAIConfig, resetAIStats };
}
