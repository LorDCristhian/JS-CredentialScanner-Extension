# JS-CredentialScanner

Extensión de navegador (Chrome/Edge) que escanea archivos JavaScript en tiempo real para detectar credenciales, secretos y API keys expuestas en código fuente del lado del cliente.

---

## ¿Qué problema resuelve?

Durante las pruebas de seguridad (pentesting, bug bounty, auditorías), uno de los hallazgos más comunes es encontrar credenciales hardcodeadas en archivos JavaScript del frontend. Revisar manualmente cada `.js` cargado por un sitio web es tedioso y propenso a errores.

**JS-CredentialScanner** automatiza este proceso: escanea continuamente los archivos `.js` que carga la página, aplica más de 30 patrones de detección, filtra falsos positivos mediante análisis de entropía, y opcionalmente valida los hallazgos con inteligencia artificial.

---

## Características principales

### Escaneo continuo
- Detecta automáticamente archivos `.js` en la página al momento de escanear
- Observa nuevos scripts cargados dinámicamente en tiempo real (MutationObserver)
- Incluye scripts de **todos los subdominios** del dominio objetivo (ej: `api.example.com`, `cdn.example.com`)

### 30+ patrones de detección

| Categoría | Patrones | Ejemplos |
|---|---|---|
| **Tokens de autenticación** | JWT, Bearer, Basic Auth | `eyJhbGc...`, `Authorization: Bearer ...` |
| **Claves de nube** | AWS, Azure, Google Cloud | `AKIA...`, `AIza...`, Connection Strings |
| **Plataformas** | GitHub, Bitbucket, Grafana | `ghp_...`, `ATBB...`, `glc_...` |
| **Contraseñas** | Hardcodeadas, en JSON, en URLs, por defecto | `password = "..."`, `"pwd": "..."` |
| **Secrets genéricos** | API keys, tokens, Base64 sospechoso | `api_key = "..."`, `secret: "..."` |
| **Bases de datos** | Connection strings, LDAP | `mongodb://user:pass@...` |
| **Infraestructura** | Private keys PEM/SSH, SAS tokens | `-----BEGIN PRIVATE KEY-----` |

### Validación multicapa para reducir falsos positivos

El escaneo pasa por **4 fases** de validación:

```
Fase 1: Regex Match
  ↓
Fase 1.5: Filtros anti-falsos positivos
  • Deduplicación
  • Detección de placeholders (${PASSWORD}, your_password_here, etc.)
  • Detección de contexto de comentarios (// # /* */)
  ↓
Fase 2: Validación de entropía de Shannon
  • Descarta valores de baja complejidad
  ↓
Fase 3: Validadores custom
  • Contraseñas por defecto (admin, 123456, changeme...)
  • Base64 (excluye imágenes, texto legible)
  • AWS Session Tokens
  ↓
Fase 4 (opcional): Validación con IA
  • Confirma si el hallazgo es una credencial real o un placeholder
```

### Validación con IA (opcional)

Integración con **3 proveedores** de IA para validación inteligente:

| Proveedor | Modelos soportados |
|---|---|
| **OpenAI** | GPT-4o, GPT-4o Mini, GPT-4 Turbo, o1, o3, o4 |
| **Google Gemini** | Gemini 2.5 Flash/Pro, Gemini 2.0 Flash, Gemini 1.5 |
| **Anthropic Claude** | Claude Sonnet 4, Claude Opus 4, Claude 3.5 Haiku/Sonnet |

La IA analiza cada hallazgo y determina si es un secreto real o un placeholder/ejemplo, reduciendo significativamente los falsos positivos.

### Consola coloreada

Los resultados del escaneo se muestran en la consola del navegador con colores:

- 🟢 **Verde**: Hallazgos aceptados
- 🔴 **Rojo**: Matches descartados (con razón: placeholder, comentario, entropía baja, etc.)
- 🟡 **Amarillo**: Pendiente de validación con IA

---

## Instalación

### Requisitos previos
- Google Chrome o Microsoft Edge (versión 88+)
- Manifest V3 compatible

### Pasos

1. Descarga o clona este repositorio
2. Abre `chrome://extensions/` en Chrome o `edge://extensions/` en Edge
3. Activa el **Modo desarrollador** (esquina superior derecha)
4. Haz clic en **Cargar extensión sin empaquetar**
5. Selecciona la carpeta del proyecto

---

## Uso

### Escaneo básico

1. Navega al sitio web que deseas analizar
2. Haz clic en el ícono de **JS-CredentialScanner** en la barra de extensiones
3. Presiona **Iniciar Escaneo**
4. Los resultados aparecerán en el popup y en la consola del navegador (`F12`)

### Configurar validación con IA

1. En el popup, activa **Habilitar validación con IA**
2. Selecciona el proveedor (OpenAI, Gemini o Claude)
3. Ingresa tu API Key
4. Haz clic en **Cargar modelos disponibles** para ver los modelos de tu cuenta
5. Selecciona el modelo deseado
6. Presiona **Guardar configuración**
7. (Opcional) Presiona **Probar conexión** para verificar

### Gestión de patrones

En la pestaña **Patrones** del popup puedes:
- Activar/desactivar patrones individuales
- Modificar la severidad de cada patrón
- Agregar patrones personalizados con regex propias

---

## Arquitectura

```
manifest.json           → Configuración de la extensión (Manifest V3)
│
├── content scripts (inyectados en cada página):
│   ├── ai-config.js    → Configuración del módulo de IA
│   ├── ai-validator.js → Llamadas a APIs de IA (OpenAI, Gemini, Claude)
│   ├── entropy-utils.js → Cálculo de entropía + validadores custom
│   ├── patterns.js     → 30+ patrones regex de detección
│   └── content.js      → Orquestador: escaneo, filtrado, reporte
│
├── background.js       → Service Worker: estado global, deduplicación, notificaciones
│
└── popup (UI):
    ├── popup.html      → Interfaz del usuario
    ├── popup.css       → Estilos (dark/light mode)
    └── popup.js        → Lógica del popup: resultados, configuración, exportación
```

---

## Niveles de severidad

| Nivel | Color | Descripción |
|---|---|---|
| **Critical** | 🔴 Rojo | Credenciales de alto riesgo (passwords, private keys, connection strings) |
| **High** | 🟠 Naranja | Tokens y API keys con acceso significativo (JWT, Bearer, AWS) |
| **Medium** | 🟡 Amarillo | Secrets genéricos que requieren contexto adicional |
| **Low** | 🔵 Azul | Hallazgos informativos (Base64 sospechoso) |

---

## Flujos de funcionamiento


### Pipeline de detección (`scanContent`)

Cada archivo `.js` descargado pasa por un pipeline de 4 fases. Cada match de regex debe sobrevivir todas las fases para ser reportado como hallazgo:

```
CONTENIDO JS
     │
     ↓
╔═══════════════════════════════════════════════════════════╗
║  FASE 1: DETECCIÓN CON REGEX                             ║
║                                                           ║
║  Itera sobre los 30+ patrones activos y ejecuta           ║
║  matchAll() sobre el contenido completo del archivo.      ║
║  Extrae el valor según captureGroup del patrón.           ║
╚═══════════════════════════════════════════════════════════╝
     │ match encontrado
     ↓
╔═══════════════════════════════════════════════════════════╗
║  FASE 1.5: FILTROS ANTI FALSOS POSITIVOS                 ║
║                                                           ║
║  R5 → Deduplicación: ¿valor:source ya fue visto?          ║
║       Si ya existe → DESCARTADO ❌                        ║
║                                                           ║
║  R2 → Placeholder: ¿Es un valor genérico?                 ║
║       ${PASSWORD}, your_password_here, CHANGEME,          ║
║       example.com, test123, etc.                          ║
║       Si es placeholder → DESCARTADO ❌                   ║
║                                                           ║
║  R4 → Comentarios: ¿Está dentro de // o /* */ o # ?       ║
║       Si está en comentario → DESCARTADO ❌               ║
╚═══════════════════════════════════════════════════════════╝
     │ pasó filtros
     ↓
╔═══════════════════════════════════════════════════════════╗
║  FASE 2: VALIDACIÓN DE ENTROPÍA (Shannon)                ║
║                                                           ║
║  Solo aplica a patrones con useEntropy: true               ║
║  Calcula la entropía del valor (bits por carácter).       ║
║  Si entropy < minEntropy → DESCARTADO ❌                  ║
║                                                           ║
║  Ejemplo:                                                 ║
║  • "password123" → 3.18 bits (baja) ❌                    ║
║  • "aK9$mP2!xL5@nQ" → 4.52 bits (alta) ✅                ║
╚═══════════════════════════════════════════════════════════╝
     │ entropía suficiente
     ↓
╔═══════════════════════════════════════════════════════════╗
║  FASE 3: VALIDADORES CUSTOM                              ║
║                                                           ║
║  Solo aplica a patrones con customValidator: true          ║
║                                                           ║
║  Password_Default_Temporary:                              ║
║    → validateDefaultPassword(): verifica contra lista     ║
║      de 15 contraseñas comunes (admin, 123456, etc.)      ║
║                                                           ║
║  Base64_Text:                                             ║
║    → validateBase64Text(): decodifica y verifica           ║
║      que no sea una imagen (PNG/JPEG/GIF headers),        ║
║      ni texto legible común                               ║
║                                                           ║
║  AWS_Session_Token:                                       ║
║    → validateAWSSessionToken(): verifica formato           ║
║      y excluye firmas de imagen                           ║
║                                                           ║
║  Si validador falla → DESCARTADO ❌                       ║
╚═══════════════════════════════════════════════════════════╝
     │ validación pasada
     ↓
╔═══════════════════════════════════════════════════════════╗
║  DECISIÓN: ¿Qué tipo de confianza tiene el hallazgo?     ║
║                                                           ║
║  ┌─ Alta confianza (sin entropía ni custom):              ║
║  │  JWT, Private Keys, Connection Strings, etc.           ║
║  │  → Reportar DIRECTAMENTE ✅                            ║
║  │                                                        ║
║  ├─ IA habilitada:                                        ║
║  │  → FASE 4: Validar con IA (ver flujo abajo)            ║
║  │                                                        ║
║  └─ IA deshabilitada:                                     ║
║     → Reportar como confianza media ✅                    ║
╚═══════════════════════════════════════════════════════════╝
```


---

## Tecnologías

- **JavaScript** vanilla (sin frameworks)
- **Chrome Extension Manifest V3**
- **APIs**: `chrome.storage`, `chrome.tabs`, `chrome.runtime`, `MutationObserver`
- **Integraciones de IA**: OpenAI Chat Completions, Google Generative AI, Anthropic Messages

---

## Limitaciones conocidas

- Solo escanea archivos `.js` **externos** (`<script src="...">`). No escanea scripts inline
- Los archivos ofuscados/minificados pueden generar falsos positivos en patrones de Base64
- La validación con IA requiere una API key válida y tiene costos asociados según el proveedor
- Dominios con TLD de más de 2 niveles no estándar (ej: `*.pvt.k12.ma.us`) pueden no ser reconocidos correctamente por el filtro de subdominios

---

## Licencia

Uso interno — Herramienta de seguridad para pruebas autorizadas.

> ⚠️ **Disclaimer**: Esta herramienta debe usarse únicamente en sitios web donde tengas autorización explícita para realizar pruebas de seguridad. El uso no autorizado puede violar leyes locales e internacionales.
