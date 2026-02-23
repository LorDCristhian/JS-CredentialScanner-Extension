// Patrones de expresiones regulares para detectar credenciales y secretos
// Versión mejorada con validación de entropía y lógicas de procesamiento
// Fecha: 2025-12-08

let CREDENTIAL_PATTERNS = [
  // ==================== LÓGICA 1: ALTA CONFIANZA (Sin Validación de Entropía) ====================

  {
    name: 'Token_JWT',
    pattern: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
    severity: 'high',
    description: 'JWT detectado',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Authorization_Basic',
    pattern: /Authorization:\sbasic\s+[a-z0-9=:_\-+/]{5,100}/gi,
    severity: 'critical',
    description: 'Authorization Basic detectado',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Authorization_Bearer',
    pattern: /Authorization:\sbearer\s+[a-z0-9=:_\-\.+/]{5,100}/gi,
    severity: 'critical',
    description: 'Authorization Bearer detectado',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Private_Key_PEM',
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g,
    severity: 'critical',
    description: 'Private Key (PEM format)',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'SSH_Private_Key',
    pattern: /-----BEGIN OPENSSH PRIVATE KEY-----[\s\S]*?-----END OPENSSH PRIVATE KEY-----/g,
    severity: 'critical',
    description: 'SSH Private Key completa',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Database_Connection_String',
    pattern: /(?:mongodb|mysql|postgresql|postgres|mssql|oracle):\/\/[^\s'"<>]+/gi,
    severity: 'critical',
    description: 'Database Connection String',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'URL_With_Credentials',
    pattern: /https?:\/\/[a-zA-Z0-9_-]+:[a-zA-Z0-9_\-!@#$%^&*()+=]+@[^\s'"<>]+/g,
    severity: 'critical',
    description: 'URL con credenciales embebidas',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Google_API_Key',
    pattern: /AIza[0-9A-Za-z\-_]{35}/gi,
    severity: 'high',
    description: 'Google API Key',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'AWS_Access_Key_ID',
    pattern: /\b((?:AKIA|ABIA|ACCA)[A-Z0-9]{16})\b/g,
    severity: 'critical',
    description: 'AWS Access Key (permanente)',
    useEntropy: false,
    captureGroup: 1
  },
  {
    name: 'AWS_Session_Token_ID',
    pattern: /\b((?:ASIA)[A-Z0-9]{16})\b/g,
    severity: 'high',
    description: 'AWS Session Token ID (temporal)',
    useEntropy: false,
    captureGroup: 1
  },
  {
    name: 'GitHub_Access_Token',
    pattern: /\b(gh[pousrSRT]_[A-Za-z0-9_]{36,255})\b/g,
    severity: 'critical',
    description: 'GitHub Access Token',
    useEntropy: false,
    captureGroup: 1
  },
  {
    name: 'Bitbucket_App_Password_Basic',
    pattern: /(?:^|[^A-Za-z0-9-_])([A-Za-z0-9-_]{1,30}):(ATBB[A-Za-z0-9_=.-]+)\b/g,
    severity: 'critical',
    description: 'Bitbucket App Password (básico)',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Bitbucket_App_Password_HTTPS',
    pattern: /https:\/\/([A-Za-z0-9-_]{1,30}):(ATBB[A-Za-z0-9_=.-]+)@bitbucket\.org/g,
    severity: 'critical',
    description: 'Bitbucket App Password (HTTPS)',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Bitbucket_App_Password_JSON',
    pattern: /"([A-Za-z0-9-_]{1,30})",\s*"(ATBB[A-Za-z0-9_=.-]+)"/g,
    severity: 'critical',
    description: 'Bitbucket App Password (JSON)',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Grafana_Cloud_API_Key',
    pattern: /\b(glc_eyJ[A-Za-z0-9+\/=]{60,160})\b/g,
    severity: 'critical',
    description: 'Grafana Cloud API Key',
    useEntropy: false,
    captureGroup: 1
  },
  {
    name: 'Grafana_Service_Account_Token',
    pattern: /\b(glsa_[0-9a-zA-Z_]{41})\b/g,
    severity: 'critical',
    description: 'Grafana Service Account Token',
    useEntropy: false,
    captureGroup: 1
  },
  {
    name: 'LDAP_OpenDSObject',
    pattern: /OpenDSObject\("(ldaps?:\/\/[\S]+)", ?"([\S]+)", ?"([\S]+)",[ \d]+\)/gi,
    severity: 'critical',
    description: 'LDAP con credenciales',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Azure_Storage_Connection_String',
    pattern: /DefaultEndpointsProtocol=https;AccountName=[^;]+;AccountKey=[A-Za-z0-9+/=]{86,88};(?:EndpointSuffix=core\.windows\.net)?/g,
    severity: 'critical',
    description: 'Azure Storage Connection String',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Azure_SAS_Token',
    pattern: /\b(?:sv=\d{4}-\d{2}-\d{2}(?:&[a-z]{1,3}=[a-z0-9%+/:=\-_T.]+){3,}&sig=[A-Za-z0-9%+/=]+)\b/gi,
    severity: 'high',
    description: 'Azure SAS Token',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Azure_SQL_Connection_String',
    pattern: /Server=tcp:[^;]+\.database\.windows\.net;[^;]*User ID=[^;]+;[^;]*Password=[^;]+;/gi,
    severity: 'critical',
    description: 'Azure SQL Connection String',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Azure_CosmosDB_Connection_String',
    pattern: /AccountEndpoint=https:\/\/[a-z0-9-]+\.documents\.azure\.com:?\d*\/?;AccountKey=[A-Za-z0-9+/]{86}==;?/gi,
    severity: 'critical',
    description: 'Azure CosmosDB Connection String',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Azure_AppConfig_Connection_String',
    pattern: /Endpoint=(https:\/\/[a-zA-Z0-9-]+\.azconfig\.io);Id=([a-zA-Z0-9+\/=]+);Secret=([a-zA-Z0-9+\/=]+)/g,
    severity: 'critical',
    description: 'Azure App Configuration Connection String',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'Azure_Container_Registry_Password',
    pattern: /\b[a-zA-Z0-9+\/]{42}\+ACR[a-zA-Z0-9]{6}\b/g,
    severity: 'critical',
    description: 'Azure Container Registry Password',
    useEntropy: false,
    captureGroup: 0
  },

  // ==================== LÓGICA 2: VALIDACIÓN CON ENTROPÍA ====================

  {
    name: 'Passwords',
    pattern: /(?:password|passwd|\bpwd\b|\bpass\b|passphrase)\s*[:=]\s*['"]([^'"]{8,})['"]?/gi,
    severity: 'critical',
    description: 'Contraseña hardcodeada',
    useEntropy: true,
    minEntropy: 2.0,
    captureGroup: 1
  },
  {
    name: 'Password_Environment_Variable',
    pattern: /(?:export\s+|set\s+)?(?:PASSWORD|PASSWD|DB_PASSWORD|API_PASSWORD|ADMIN_PASSWORD)\s*=\s*['"]?([^'";\s]{8,})['"]?/gi,
    severity: 'critical',
    description: 'Password en variable de entorno',
    useEntropy: true,
    minEntropy: 2.0,
    captureGroup: 1
  },
  {
    name: 'Password_JSON',
    pattern: /"(?:password|passwd|pwd)":\s*"([^"]{8,})"/gi,
    severity: 'critical',
    description: 'Password en JSON',
    useEntropy: true,
    minEntropy: 2.0,
    captureGroup: 1
  },
  {
    name: 'Password_URL_Parameter',
    pattern: /[?&](?:password|passwd|pwd)=([^&\s'"<>]{8,})/gi,
    severity: 'critical',
    description: 'Password en parámetro URL',
    useEntropy: true,
    minEntropy: 2.0,
    captureGroup: 1
  },
  {
    name: 'Password_With_Prefix',
    pattern: /(?:db_password|database_password|admin_password|user_password|root_password|mysql_password|postgres_password)\s*[:=]\s*['"]([^'"]{8,})['"]?/gi,
    severity: 'critical',
    description: 'Password con prefijo específico',
    useEntropy: true,
    minEntropy: 2.0,
    captureGroup: 1
  },
  {
    name: 'Generic_API_Key',
    pattern: /(?:api[_-]?key|apikey|api[_-]?secret)\s*[:=]\s*['"]([a-zA-Z0-9_\-]{20,})['"]?/gi,
    severity: 'high',
    description: 'API Key genérica',
    useEntropy: true,
    minEntropy: 3.5,
    captureGroup: 1
  },
  {
    name: 'Generic_Secret_Base64',
    pattern: /(?:secret|api[_-]?key|token|key)\s*[:=]\s*['"]?([A-Za-z0-9+/=]{20,})['"]?/gi,
    severity: 'medium',
    description: 'Secret/API Key en Base64',
    useEntropy: true,
    minEntropy: 3.5,
    captureGroup: 1
  },
  {
    name: 'AWS_Secret_Access_Key',
    pattern: /(?:aws_secret_access_key|secret[_-]?key)\s*[:=]\s*['"]?([A-Za-z0-9/+=]{40})['"]?/gi,
    severity: 'critical',
    description: 'AWS Secret Access Key',
    useEntropy: true,
    minEntropy: 4.0,
    captureGroup: 1
  },
  {
    name: 'AWS_Session_Token',
    pattern: /(?:[^A-Za-z0-9+\/]|^)([a-zA-Z0-9+\/]{100,}={0,3})(?:[^A-Za-z0-9+\/=]|$)/g,
    severity: 'medium',
    description: 'AWS Session Token (temporal)',
    useEntropy: true,
    minEntropy: 4.2,
    customValidator: true,
    captureGroup: 1
  },
  {
    name: 'LDAP_URI',
    pattern: /\b(?:ldaps?:\/\/[\S]+)\b/gi,
    severity: 'medium',
    description: 'LDAP URI',
    useEntropy: false,
    captureGroup: 0
  },
  {
    name: 'LDAP_Password',
    pattern: /(?:pass)[\s\S]{0,40}['"]([S]{4,48})['"]/gi,
    severity: 'critical',
    description: 'LDAP Password',
    useEntropy: true,
    minEntropy: 3.0,
    captureGroup: 1
  },
  {
    name: 'Autopilot_API_Key',
    pattern: /(?:autopilot)[\s\S]{0,40}\b([0-9a-f]{32})\b/gi,
    severity: 'high',
    description: 'Autopilot API Key',
    useEntropy: true,
    minEntropy: 3.5,
    captureGroup: 1
  },
  {
    name: 'Azure_Client_Secret',
    pattern: /(?:client[_-]?secret|secret[_-]?(?:key|value))\s*[:=]\s*['"]([A-Za-z0-9\-_~.!@#$%^&*()+=]{16,})['"]?/gi,
    severity: 'critical',
    description: 'Azure Client Secret',
    useEntropy: true,
    minEntropy: 3.5,
    captureGroup: 1
  },
  {
    name: 'Azure_Storage_Access_Key',
    pattern: /(?:Access|Account|Storage)[_.-]?Key[\s\S]{0,25}([a-zA-Z0-9+\/-]{86,88}={0,2})/gi,
    severity: 'critical',
    description: 'Azure Storage Access Key',
    useEntropy: true,
    minEntropy: 4.0,
    captureGroup: 1
  },
  {
    name: 'Azure_CosmosDB_Key',
    pattern: /\b([A-Za-z0-9]{86}==)\b/g,
    severity: 'critical',
    description: 'Azure CosmosDB Key',
    useEntropy: true,
    minEntropy: 4.0,
    captureGroup: 1
  },
  {
    name: 'Azure_API_Management_Password',
    pattern: /(?:azure|password)[\s\S]{0,40}\b(git&[0-9]{12}&[a-zA-Z0-9\/+]{85}[a-zA-Z0-9]==)\b/gi,
    severity: 'critical',
    description: 'Azure API Management Password',
    useEntropy: true,
    minEntropy: 4.0,
    captureGroup: 1
  },
  {
    name: 'Azure_API_Management_Subscription_Key',
    pattern: /(?:azure[_-]?(?:api|apim|subscription)|\.azure-api\.net|subscription[_-]?key)[\s\S]{0,20}([a-zA-Z0-9]{32})/gi,
    severity: 'critical',
    description: 'Azure API Management Subscription Key',
    useEntropy: true,
    minEntropy: 3.8,
    captureGroup: 1
  },
  {
    name: 'Azure_DevOps_PAT',
    pattern: /(?:azure)[\s\S]{0,40}\b([0-9a-z]{52})\b/gi,
    severity: 'critical',
    description: 'Azure DevOps Personal Access Token',
    useEntropy: true,
    minEntropy: 3.8,
    captureGroup: 1
  },
  {
    name: 'Azure_Direct_Management_Key',
    pattern: /(?:azure|\.management\.azure-api\.net)[\s\S]{0,40}([a-zA-Z0-9+\/]{83,85}[a-zA-Z0-9]==)/gi,
    severity: 'critical',
    description: 'Azure Direct Management Key',
    useEntropy: true,
    minEntropy: 4.0,
    captureGroup: 1
  },
  {
    name: 'Azure_OpenAI_API_Key',
    pattern: /(?:api[_.-]?key|openai[_.-]?key)[\s\S]{0,40}\b([a-f0-9]{32})\b/gi,
    severity: 'critical',
    description: 'Azure OpenAI API Key',
    useEntropy: true,
    minEntropy: 3.5,
    captureGroup: 1
  },
  {
    name: 'Azure_Function_Key',
    pattern: /(x-functions-key|code)\s*[:=]\s*['"]([A-Za-z0-9\-_]{20,})['"]?/gi,
    severity: 'high',
    description: 'Azure Function Key',
    useEntropy: true,
    minEntropy: 3.5,
    captureGroup: 2
  },
  {
    name: 'Azure_Search_Admin_Key',
    pattern: /(?:azure)[\s\S]{0,40}\b([0-9a-zA-Z]{52})\b/gi,
    severity: 'critical',
    description: 'Azure Search Admin Key',
    useEntropy: true,
    minEntropy: 3.8,
    captureGroup: 1
  },

  // ==================== LÓGICA 3: VALIDACIÓN PERSONALIZADA ====================

  {
    name: 'Password_Default_Temporary',
    pattern: /(?:password|passwd|pwd)\s*[:=]\s*['"]?(admin|password|123456|default|temp|changeme|root|test|admin123|password123|12345678|qwerty|abc123|letmein|welcome)['"]?/gi,
    severity: 'critical',
    description: 'Password por defecto/temporal',
    useEntropy: false,
    customValidator: true,
    captureGroup: 1
  },
  {
    name: 'Base64_Text',
    pattern: /(?<![A-Za-z0-9+/=])(?:[A-Za-z0-9+/]{4}){5,22}(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?(?![A-Za-z0-9+/=])/g,
    severity: 'low',
    description: 'Texto en Base64',
    useEntropy: true,
    minEntropy: 4.5,
    customValidator: true,
    captureGroup: 0
  }
];

// Exportar para uso en otros scripts
if (typeof module !== 'undefined' && module.exports) {
  module.exports = CREDENTIAL_PATTERNS;
}
