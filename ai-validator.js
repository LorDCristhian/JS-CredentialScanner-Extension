/**
 * Módulo de validación con IA
 * Valida hallazgos usando modelos de lenguaje para reducir falsos positivos
 */

// ==================== RATE LIMITING ====================

/**
 * Sistema de rate limiting para controlar llamadas concurrentes a la API
 * Máximo 3 llamadas simultáneas con 200ms de delay entre cada una
 */
const AI_RATE_LIMIT = {
    maxConcurrent: 3,
    delayMs: 200,
    activeRequests: 0,
    queue: []
};

/**
 * Envuelve una función async con rate limiting
 * @param {Function} fn - Función async a ejecutar
 * @returns {Promise} - Resultado de la función
 */
function rateLimitedCall(fn) {
    return new Promise((resolve, reject) => {
        const execute = async () => {
            AI_RATE_LIMIT.activeRequests++;
            try {
                const result = await fn();
                resolve(result);
            } catch (error) {
                reject(error);
            } finally {
                AI_RATE_LIMIT.activeRequests--;
                processQueue();
            }
        };

        if (AI_RATE_LIMIT.activeRequests < AI_RATE_LIMIT.maxConcurrent) {
            execute();
        } else {
            AI_RATE_LIMIT.queue.push(execute);
        }
    });
}

/**
 * Procesa la cola de llamadas pendientes
 */
function processQueue() {
    if (AI_RATE_LIMIT.queue.length > 0 && AI_RATE_LIMIT.activeRequests < AI_RATE_LIMIT.maxConcurrent) {
        const next = AI_RATE_LIMIT.queue.shift();
        setTimeout(next, AI_RATE_LIMIT.delayMs);
    }
}

// ==================== VALIDACIÓN CON IA ====================

/**
 * Valida un hallazgo usando IA
 * @param {string} valor - El valor detectado
 * @param {object} pattern - El patrón que lo detectó
 * @returns {Promise<object>} - {isReal: boolean, confidence: number, reasoning: string}
 */
async function validateWithAI(valor, pattern) {
    // Log de debug para verificar estado
    console.log(`[AI Validator] Estado: enabled=${AI_CONFIG.enabled}, hasApiKey=${!!AI_CONFIG.apiKey}`);

    // Verificar si IA está habilitada
    if (!AI_CONFIG.enabled || !AI_CONFIG.apiKey) {
        console.log(`[AI Validator] IA deshabilitada o sin API key, saltando validación`);
        return {
            isReal: true,
            confidence: 0.5,
            reasoning: 'AI validation disabled',
            skipped: true
        };
    }

    // Incrementar contador
    AI_CONFIG.stats.totalValidations++;

    try {
        // Construir prompt
        const prompt = buildAIPrompt(valor, pattern);

        // Llamar a la API con rate limiting
        const response = await rateLimitedCall(async () => {
            switch (AI_CONFIG.provider) {
                case 'openai':
                    return await callOpenAI(prompt);
                case 'gemini':
                    return await callGemini(prompt);
                case 'claude':
                    return await callClaude(prompt);
                default:
                    throw new Error(`Unknown provider: ${AI_CONFIG.provider}`);
            }
        });

        console.log(`[AI Validator] Rate limit: ${AI_RATE_LIMIT.activeRequests} activas, ${AI_RATE_LIMIT.queue.length} en cola`);

        // Actualizar estadísticas
        if (response.isReal) {
            AI_CONFIG.stats.realSecrets++;
        } else {
            AI_CONFIG.stats.placeholders++;
        }

        // Guardar estadísticas en storage
        saveAIConfig().catch(err => console.error('[AI Validator] Error guardando stats:', err));

        return response;

    } catch (error) {
        console.error('❌ AI validation error:', error);
        AI_CONFIG.stats.errors++;

        // Guardar estadísticas incluso en error
        saveAIConfig().catch(err => console.error('[AI Validator] Error guardando stats:', err));

        // En caso de error, reportar por defecto (mejor falso positivo)
        return {
            isReal: true,
            confidence: 0.5,
            reasoning: `AI error: ${error.message}`,
            error: true
        };
    }
}

/**
 * Construye el prompt para la IA
 */
function buildAIPrompt(valor, pattern) {
    return `Eres un experto en seguridad informática especializado en detectar credenciales y secretos expuestos.

DATOS DEL HALLAZGO:
- Valor detectado: "${valor}"
- Tipo de patrón: ${pattern.name}
- Descripción: ${pattern.description}
- Severidad: ${pattern.severity}

OBJETIVO:
Determina si este valor es un SECRETO REAL que representa un riesgo de seguridad o un PLACEHOLDER/EJEMPLO sin valor real.

═══════════════════════════════════════════════════════════════════
CRITERIOS DE EVALUACIÓN:
═══════════════════════════════════════════════════════════════════

1. SECRETOS REALES (Clasificar como REAL):

   A. Credenciales débiles pero funcionales:
      ✓ Contraseñas comunes: "123456", "password", "admin", "qwerty"
      ✓ Patrones simples: "abc123", "password1", "admin123"
      ✓ Defaults conocidos: "root", "toor", "changeme"

   B. Tokens y API keys con formato válido:
      ✓ Formato correcto del servicio (AWS: AKIA*, GitHub: ghp_*, etc.)
      ✓ Longitud apropiada (>= 20 caracteres para tokens)
      ✓ Alta entropía y caracteres aleatorios
      ✓ Prefijos de servicios conocidos

   C. Credenciales hardcodeadas:
      ✓ Valores en código productivo sin indicadores de ejemplo
      ✓ Connection strings con passwords reales
      ✓ Variables con valores asignados directamente

2. PLACEHOLDERS/EJEMPLOS (Clasificar como PLACEHOLDER):

   A. Palabras clave explícitas (EN/ES):
      ✗ Inglés: "example", "sample", "demo", "test", "dummy", "fake"
      ✗ Inglés: "your", "my", "insert", "replace", "enter", "put"
      ✗ Español: "ejemplo", "prueba", "tu", "mi", "inserta", "reemplaza"
      
   B. Patrones de documentación:
      ✗ "YOUR_*_HERE", "REPLACE_WITH_*", "INSERT_*", "TU_*_AQUI"
      ✗ "<valor>", "[clave]", "{token}", "***", "xxxx", "****"
      
   C. Formatos de template:
      ✗ Variables sin valor: "\${API_KEY}", "$YOUR_PASSWORD", "{{secret}}"
      ✗ Notación de plantilla: "<%= key %>", "<<TOKEN>>"

═══════════════════════════════════════════════════════════════════
REGLAS DE DECISIÓN:
═══════════════════════════════════════════════════════════════════

PRIORIDAD 1 - Clasificar como PLACEHOLDER si cumple CUALQUIERA:
→ Contiene palabras clave de placeholder (example, sample, your, test, tu, ejemplo, etc.)
→ Usa notación de template (<>, [], {{}}, \${})
→ Es excesivamente descriptivo/instructivo ("your-api-key-from-dashboard")
→ Tiene guiones con palabras instructivas ("pon-tu-clave-aqui")

PRIORIDAD 2 - Clasificar como REAL si NO tiene indicadores de placeholder Y:
→ Tiene formato válido para el tipo de patrón detectado
→ Longitud y complejidad apropiadas
→ Podría funcionar como credencial (incluso si es débil)

REGLA DE ORO:
⚠️ En caso de duda, clasificar como REAL (mejor un falso positivo que dejar pasar un secreto real)

═══════════════════════════════════════════════════════════════════
EJEMPLOS DE CLASIFICACIÓN:
═══════════════════════════════════════════════════════════════════

✓ REAL:
  • "123456" → Contraseña débil pero real (sin palabras placeholder)
  • "admin" → Credencial común pero funcional
  • "password1" → Contraseña predecible pero real
  • "Passw0rd!" → Contraseña común con formato válido
  • "AKIAIOSFODNN7EXAMPLEKEY" → Formato AWS válido (aunque tenga "EXAMPLE")
  • "sk-proj-abc123xyz789..." → Token con formato válido

✗ PLACEHOLDER:
  • "your-password-here" → Contiene "your" + "here"
  • "example_api_key" → Contiene "example"
  • "INSERT_YOUR_TOKEN" → Patrón instructivo
  • "<enter-your-key>" → Notación de placeholder
  • "test_12345" → Contiene "test"
  • "password_example" → Contiene "example"
  • "\${DATABASE_PASSWORD}" → Variable sin valor
  • "tu-contraseña-aqui" → Español, contiene "tu" + "aqui"
  • "YOUR_SECRET_KEY" → Mayúsculas descriptivas con "YOUR"
  • "ejemplo123" → Contiene "ejemplo"

═══════════════════════════════════════════════════════════════════
CASOS ESPECIALES:
═══════════════════════════════════════════════════════════════════

- Valores con "EXAMPLE" en servicios cloud (AWS, etc.):
  → Si tiene formato válido completo → REAL (con confianza media)
  
- Contraseñas muy cortas (<6 caracteres):
  → Evaluar presencia de palabras placeholder primero
  → Si no hay indicadores → REAL

- Números secuenciales puros ("12345678"):
  → Si longitud >= 8 y no hay otros indicadores → REAL
  
- Defaults de frameworks/servicios:
  → Si son defaults documentados conocidos → PLACEHOLDER
  → Si son configuraciones custom → REAL

- Mix de idiomas:
  → Cualquier palabra placeholder en cualquier idioma → PLACEHOLDER

═══════════════════════════════════════════════════════════════════
FORMATO DE RESPUESTA:
═══════════════════════════════════════════════════════════════════

Responde ÚNICAMENTE con JSON válido (sin markdown, sin texto adicional):

{
  "classification": "REAL" o "PLACEHOLDER",
  "confidence": 0.0-1.0,
  "reasoning": "Explicación clara y concisa en máximo 2 líneas"
}

IMPORTANTE:
✓ Responde SOLO el JSON, nada más
✓ Confidence: 0.9-1.0 = muy seguro, 0.7-0.89 = seguro, 0.5-0.69 = duda moderada
✓ En caso de duda razonable (confidence < 0.7): clasificar como REAL
✓ Reasoning debe explicar el factor decisivo de la clasificación`;
}

// ==================== LLAMADAS A APIs ====================

/**
 * Obtiene el modelo a usar para el proveedor actual
 * Usa customModel si está definido, sino el modelo por defecto
 */
function getModelForProvider(provider) {
    if (AI_CONFIG.customModel && AI_CONFIG.customModel.trim() !== '') {
        return AI_CONFIG.customModel.trim();
    }
    return AI_CONFIG.models[provider] || AI_CONFIG.models.openai;
}

/**
 * Llama a OpenAI API
 */
async function callOpenAI(prompt) {
    const model = getModelForProvider('openai');
    const endpoint = AI_CONFIG.customEndpoint
        ? `${AI_CONFIG.customEndpoint.replace(/\/+$/, '')}/v1/chat/completions`
        : AI_CONFIG.endpoints.openai;

    // Obtener capacidades del cache o inferir por regex como fallback
    const caps = AI_CONFIG.fetchedModels[model] || (() => {
        const isReasoning = /^(o1|o3|o4)/.test(model);
        const isLegacy = /^(gpt-3\.5|gpt-4(?!o))/.test(model);
        return {
            tokenParam: isLegacy ? 'max_tokens' : 'max_completion_tokens',
            supportsTemperature: !isReasoning,
            supportsJsonFormat: !isReasoning,
            supportsSystemMessage: !isReasoning
        };
    })();

    console.log(`[AI Validator] OpenAI - Modelo: ${model}, Endpoint: ${endpoint}, Caps:`, caps);

    const messages = [];
    if (caps.supportsSystemMessage !== false) {
        messages.push({
            role: 'system',
            content: 'Eres un experto en seguridad. Analiza valores y clasifícalos como SECRETO REAL o PLACEHOLDER. Responde SIEMPRE en formato JSON válido.'
        });
    }
    messages.push({ role: 'user', content: prompt });

    const body = { model, messages };

    // Usar el parámetro de tokens correcto según las capacidades
    body[caps.tokenParam || 'max_completion_tokens'] = AI_CONFIG.maxTokens;

    if (caps.supportsTemperature) {
        body.temperature = AI_CONFIG.temperature;
    }
    if (caps.supportsJsonFormat) {
        body.response_format = { type: "json_object" };
    }

    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${AI_CONFIG.apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`OpenAI API error (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    return parseAIResponse(data.choices[0].message.content);
}

/**
 * Llama a Google Gemini API
 */
async function callGemini(prompt) {
    const model = getModelForProvider('gemini');
    const baseEndpoint = AI_CONFIG.customEndpoint
        ? AI_CONFIG.customEndpoint.replace(/\/+$/, '')
        : 'https://generativelanguage.googleapis.com/v1beta';
    const endpoint = `${baseEndpoint}/models/${model}:generateContent?key=${AI_CONFIG.apiKey}`;

    // Usar capacidades cacheadas si existen
    const caps = AI_CONFIG.fetchedModels[model] || {};
    const maxTokens = Math.min(AI_CONFIG.maxTokens, caps.maxOutputTokens || 8192);

    console.log(`[AI Validator] Gemini - Modelo: ${model}, MaxTokens: ${maxTokens}, Caps:`, caps);

    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            contents: [{
                parts: [{
                    text: prompt
                }]
            }],
            generationConfig: {
                temperature: AI_CONFIG.temperature,
                maxOutputTokens: maxTokens,
                responseMimeType: "application/json"
            }
        })
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Gemini API error (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    const text = data.candidates[0].content.parts[0].text;
    return parseAIResponse(text);
}

/**
 * Llama a Claude API
 */
async function callClaude(prompt) {
    const model = getModelForProvider('claude');
    const endpoint = AI_CONFIG.customEndpoint
        ? `${AI_CONFIG.customEndpoint.replace(/\/+$/, '')}/v1/messages`
        : AI_CONFIG.endpoints.claude;

    console.log(`[AI Validator] Claude - Modelo: ${model}, Endpoint: ${endpoint}`);

    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'x-api-key': AI_CONFIG.apiKey,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: model,
            max_tokens: AI_CONFIG.maxTokens,
            temperature: AI_CONFIG.temperature,
            messages: [{
                role: 'user',
                content: prompt
            }]
        })
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Claude API error (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    return parseAIResponse(data.content[0].text);
}

// ==================== PARSING ROBUSTO DE RESPUESTAS ====================

/**
 * Construye el resultado normalizado desde un objeto parseado
 */
function buildParsedResult(parsed, parseError = false) {
    return {
        isReal: (parsed.classification || '').toUpperCase() === 'REAL',
        confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.5,
        reasoning: parsed.reasoning || 'No reasoning provided',
        provider: AI_CONFIG.provider,
        model: getModelForProvider(AI_CONFIG.provider),
        parseError: parseError
    };
}

/**
 * Parsea la respuesta de la IA con múltiples estrategias
 * Escalonamiento: JSON directo → JSON embebido → Campos regex → Heurísticas
 */
function parseAIResponse(content) {
    // Paso 1: JSON directo
    try {
        const parsed = JSON.parse(content);
        if (parsed.classification) {
            return buildParsedResult(parsed);
        }
    } catch (e) {
        // Continuar con siguiente estrategia
    }

    // Paso 2: Extraer JSON embebido (la IA a veces envuelve JSON en markdown ```json...```)
    const jsonBlockMatch = content.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
    if (jsonBlockMatch) {
        try {
            const parsed = JSON.parse(jsonBlockMatch[1]);
            if (parsed.classification) {
                return buildParsedResult(parsed, true);
            }
        } catch (e) {
            // Continuar
        }
    }

    // Paso 3: Extraer primer objeto JSON que contenga "classification"
    const jsonMatch = content.match(/\{[^{}]*"classification"[^{}]*\}/);
    if (jsonMatch) {
        try {
            const parsed = JSON.parse(jsonMatch[0]);
            if (parsed.classification) {
                return buildParsedResult(parsed, true);
            }
        } catch (e) {
            // Continuar
        }
    }

    // Paso 4: Extraer campos individuales con regex
    const classMatch = content.match(/"classification"\s*:\s*"(REAL|PLACEHOLDER)"/i);
    const confMatch = content.match(/"confidence"\s*:\s*([\d.]+)/);
    const reasonMatch = content.match(/"reasoning"\s*:\s*"([^"]+)"/);

    if (classMatch) {
        return {
            isReal: classMatch[1].toUpperCase() === 'REAL',
            confidence: confMatch ? parseFloat(confMatch[1]) : 0.5,
            reasoning: reasonMatch ? reasonMatch[1] : 'Extracted from partial response',
            provider: AI_CONFIG.provider,
            model: getModelForProvider(AI_CONFIG.provider),
            parseError: true
        };
    }

    // Paso 5: Heurísticas con contexto negativo (último recurso)
    const upperContent = content.toUpperCase();
    const hasPlaceholder = upperContent.includes('PLACEHOLDER');
    const hasReal = upperContent.includes('"REAL"') ||
        (upperContent.includes('REAL') && !upperContent.includes('NOT REAL') && !upperContent.includes('NO ES REAL'));

    // Si ambos aparecen, priorizar PLACEHOLDER (más conservador)
    let isReal;
    if (hasPlaceholder && hasReal) {
        // Contar ocurrencias para decidir
        const placeholderCount = (upperContent.match(/PLACEHOLDER/g) || []).length;
        const realCount = (upperContent.match(/\bREAL\b/g) || []).length;
        isReal = realCount > placeholderCount;
    } else {
        isReal = hasReal && !hasPlaceholder;
    }

    return {
        isReal: isReal,
        confidence: 0.3,  // Baja confianza porque fue heurística
        reasoning: content.substring(0, 200),
        provider: AI_CONFIG.provider,
        model: getModelForProvider(AI_CONFIG.provider),
        parseError: true
    };
}

// ==================== UTILITIES ====================

/**
 * Determina si un patrón necesita validación con IA
 */
function needsAIValidation(pattern) {
    // Alta confianza → NO necesita IA
    if (!pattern.useEntropy && !pattern.customValidator) {
        return false;
    }

    // Cualquier otra combinación → SÍ necesita IA
    return true;
}

// Exportar para uso en otros scripts
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { validateWithAI, needsAIValidation, rateLimitedCall, parseAIResponse };
}
