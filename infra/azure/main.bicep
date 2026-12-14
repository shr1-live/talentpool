// TalentPool on Azure: API on Container Apps, web app on Static Web Apps, logs and errors in Application Insights.
// Data stays on Supabase (database, sign-in, resume files) unless usePostgresFlexible is true. See docs/AZURE.md.
//
//   az group create -n rg-talentpool -l centralindia
//   az deployment group create -g rg-talentpool -f infra/azure/main.bicep -p infra/azure/main.parameters.json
targetScope = 'resourceGroup'

@description('Short name used in every resource name.')
param name string = 'talentpool'
param location string = resourceGroup().location
@description('API container image, e.g. ghcr.io/shr1-live/talentpool-api:latest')
param apiImage string
@description('Public address of the web app (custom domain or the Static Web App address). Used for CORS and links in emails.')
param webUrl string

@secure()
param databaseConnectionString string
param supabaseUrl string
@secure()
param supabaseServiceRoleKey string
@secure()
param supabaseJwtSecret string = ''
@secure()
param teamsWebhookUrl string = ''
param microsoftTenantId string = ''
param microsoftClientId string = ''
@secure()
param microsoftClientSecret string = ''
param microsoftOrganizerEmail string = ''
@secure()
param smtpPassword string = ''
param smtpUser string = ''
param smtpHost string = 'smtp.office365.com'
param emailFrom string = ''

@description('Create Azure Database for PostgreSQL instead of using Supabase for data (sign-in and files still need Supabase until phase 2 of docs/AZURE.md).')
param usePostgresFlexible bool = false
@secure()
param postgresAdminPassword string = ''

var tags = { app: 'talentpool' }

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'log-${name}'
  location: location
  tags: tags
  properties: { sku: { name: 'PerGB2018' }, retentionInDays: 30 }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: 'appi-${name}'
  location: location
  tags: tags
  kind: 'web'
  properties: { Application_Type: 'web', WorkspaceResourceId: logs.id }
}

resource env 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: 'cae-${name}'
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: { destination: 'log-analytics', logAnalyticsConfiguration: { customerId: logs.properties.customerId, sharedKey: logs.listKeys().primarySharedKey } }
  }
}

resource api 'Microsoft.App/containerApps@2024-03-01' = {
  name: 'ca-${name}-api'
  location: location
  tags: tags
  properties: {
    managedEnvironmentId: env.id
    configuration: {
      ingress: { external: true, targetPort: 8080, transport: 'auto', allowInsecure: false }
      secrets: [
        { name: 'db', value: usePostgresFlexible ? 'Host=${pg.properties.fullyQualifiedDomainName};Database=postgres;Username=tpadmin;Password=${postgresAdminPassword};SSL Mode=Require' : databaseConnectionString }
        { name: 'supabase-key', value: supabaseServiceRoleKey }
        { name: 'supabase-jwt', value: empty(supabaseJwtSecret) ? 'unset' : supabaseJwtSecret }
        { name: 'teams', value: empty(teamsWebhookUrl) ? 'unset' : teamsWebhookUrl }
        { name: 'ms-secret', value: empty(microsoftClientSecret) ? 'unset' : microsoftClientSecret }
        { name: 'smtp', value: empty(smtpPassword) ? 'unset' : smtpPassword }
        { name: 'appinsights', value: insights.properties.ConnectionString }
      ]
    }
    template: {
      containers: [
        {
          name: 'api'
          image: apiImage
          resources: { cpu: json('0.5'), memory: '1Gi' }
          env: [
            { name: 'ASPNETCORE_ENVIRONMENT', value: 'Production' }
            { name: 'ConnectionStrings__Default', secretRef: 'db' }
            { name: 'Supabase__Url', value: supabaseUrl }
            { name: 'Supabase__ServiceRoleKey', secretRef: 'supabase-key' }
            { name: 'Supabase__JwtSecret', secretRef: 'supabase-jwt' }
            { name: 'Cors__Origins', value: webUrl }
            { name: 'Email__AppUrl', value: webUrl }
            { name: 'Email__Provider', value: empty(smtpPassword) ? 'log' : 'smtp' }
            { name: 'Email__From', value: emailFrom }
            { name: 'Email__SmtpHost', value: smtpHost }
            { name: 'Email__SmtpUser', value: smtpUser }
            { name: 'Email__SmtpPassword', secretRef: 'smtp' }
            { name: 'Teams__WebhookUrl', secretRef: 'teams' }
            { name: 'Microsoft__TenantId', value: microsoftTenantId }
            { name: 'Microsoft__ClientId', value: microsoftClientId }
            { name: 'Microsoft__ClientSecret', secretRef: 'ms-secret' }
            { name: 'Microsoft__OrganizerEmail', value: microsoftOrganizerEmail }
            { name: 'Auth__DemoMode', value: 'false' }
            { name: 'Jobs__Enabled', value: 'true' }
            { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', secretRef: 'appinsights' }
          ]
          probes: [
            { type: 'Liveness', httpGet: { path: '/health', port: 8080 }, initialDelaySeconds: 20, periodSeconds: 30 }
            { type: 'Readiness', httpGet: { path: '/health', port: 8080 }, initialDelaySeconds: 10, periodSeconds: 15 }
          ]
        }
      ]
      // One always-on replica: the reminder/email workers and live updates (SignalR) run in-process.
      // Before going above 1, add Azure SignalR Service and move jobs to a Container Apps Job (docs/AZURE.md).
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
}

resource web 'Microsoft.Web/staticSites@2023-12-01' = {
  name: 'swa-${name}'
  location: 'eastasia' // Static Web Apps has a fixed set of regions; content is served from a global edge anyway
  tags: tags
  sku: { name: 'Standard', tier: 'Standard' }
  properties: {}
}

resource pg 'Microsoft.DBforPostgreSQL/flexibleServers@2023-12-01-preview' = if (usePostgresFlexible) {
  name: 'psql-${name}'
  location: location
  tags: tags
  sku: { name: 'Standard_B1ms', tier: 'Burstable' }
  properties: {
    version: '16'
    administratorLogin: 'tpadmin'
    administratorLoginPassword: postgresAdminPassword
    storage: { storageSizeGB: 32 }
    backup: { backupRetentionDays: 7, geoRedundantBackup: 'Disabled' }
    highAvailability: { mode: 'Disabled' }
  }
}

output apiUrl string = 'https://${api.properties.configuration.ingress.fqdn}'
output webDefaultUrl string = 'https://${web.properties.defaultHostname}'
output appInsightsName string = insights.name
