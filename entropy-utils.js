// Utilidades para cálculo de entropía y validación de patrones
// Fecha: 2025-12-08

/**
 * Calcula la entropía de Shannon para una cadena
 * @param {string} str - Cadena a analizar
 * @returns {number} - Valor de entropía (típicamente 0-8)
 */
function calculateEntropy(str) {
    if (!str || str.length === 0) return 0;

    // Contar frecuencia de cada carácter
    const frequencies = {};
    for (let char of str) {
        frequencies[char] = (frequencies[char] || 0) + 1;
    }

    // Calcular entropía usando la fórmula de Shannon
    let entropy = 0;
    const len = str.length;

    for (let char in frequencies) {
        const probability = frequencies[char] / len;
        entropy -= probability * Math.log2(probability);
    }

    return entropy;
}

/**
 * Validador para contraseñas por defecto/temporales
 * @param {string} valor - Valor a validar
 * @returns {object} - Resultado de validación
 */
function validateDefaultPassword(valor) {
    const COMMON_PASSWORDS = [
        'admin', 'password', '123456', 'default', 'temp',
        'changeme', 'root', 'test', 'admin123', 'password123',
        '12345678', 'qwerty', 'abc123', 'letmein', 'welcome'
    ];

    if (COMMON_PASSWORDS.includes(valor.toLowerCase())) {
        return {
            esValido: true,
            confianza: 'high',
            razon: 'common_password',
            mensaje: `"${valor}" es una contraseña muy común`
        };
    }

    return { esValido: false };
}

/**
 * Validador para Base64 sospechoso
 * @param {string} valor - Valor Base64 a validar
 * @returns {object} - Resultado de validación
 */
function validateBase64Text(valor) {
    // Firmas de imágenes conocidas
    const IMAGE_SIGNATURES = {
        png: /^iVBORw0KGgo/,
        jpeg: /^\/9j\//,
        gif: /^R0lGOD/,
        webp: /^UklGR/,
        bmp: /^Qk/,
        svg: /^PHN2Zy/
    };

    // Verificar si es una imagen
    for (let [tipo, signature] of Object.entries(IMAGE_SIGNATURES)) {
        if (signature.test(valor)) {
            return {
                esValido: false,
                razon: 'image_data',
                mensaje: `Datos de imagen ${tipo.toUpperCase()}`
            };
        }
    }

    // Excluir Data URLs
    if (valor.includes('data:image/') || valor.includes('data:application/')) {
        return {
            esValido: false,
            razon: 'data_url',
            mensaje: 'Data URL detectada'
        };
    }

    // Intentar decodificar
    try {
        const decoded = atob(valor);

        // Si es texto ASCII legible común, probablemente no es secreto
        if (/^[a-zA-Z0-9\s.,!?-]+$/.test(decoded) && decoded.length < 50) {
            return {
                esValido: false,
                razon: 'readable_text',
                mensaje: `Texto legible: "${decoded}"`
            };
        }

        // Si contiene palabras comunes en inglés, probablemente no es secreto
        const commonWords = ['hello', 'world', 'test', 'example', 'demo', 'sample'];
        if (commonWords.some(word => decoded.toLowerCase().includes(word))) {
            return {
                esValido: false,
                razon: 'common_words',
                mensaje: 'Contiene palabras comunes'
            };
        }

        // Calcular entropía del valor decodificado también
        const decodedEntropy = calculateEntropy(decoded);

        // Si la entropía del decodificado es muy baja, no es secreto
        if (decodedEntropy < 3.0) {
            return {
                esValido: false,
                razon: 'low_decoded_entropy',
                mensaje: `Entropía decodificada baja: ${decodedEntropy.toFixed(2)}`
            };
        }

    } catch (e) {
        // No es Base64 válido
        return {
            esValido: false,
            razon: 'invalid_base64',
            mensaje: 'No es Base64 válido'
        };
    }

    // Si pasó todas las validaciones, es sospechoso
    return {
        esValido: true,
        confianza: 'medium',
        razon: 'suspicious_base64',
        mensaje: 'Base64 sospechoso con alta entropía'
    };
}

// Exportar funciones
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        calculateEntropy,
        validateDefaultPassword,
        validateBase64Text
    };
}
