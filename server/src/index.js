const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require('path');
const config = require('./config');
const errorHandler = require('./middleware/errorHandler');

let compression = null;
try {
  compression = require('compression');
} catch {
  // Optional
}

const authRoutes = require('./routes/auth.routes');
const crmRoutes = require('./routes/crm.routes');
const driveRoutes = require('./routes/drive.routes');

const app = express();

app.use(helmet());
if (compression) app.use(compression());
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev'));

// Static archive endpoints
app.use('/archive', express.static(path.join(__dirname, '../../archive')));

// Health & Status
app.get('/', (req, res) => {
  res.json({
    status: 'online',
    project: 'Maa Ashapura Enterprise - LPG Agency SaaS CRM Backend',
    dealerFor: 'Go Gas (Anjar - Kutch)',
    backendMode: config.backendMode,
    githubDatabase: `${config.githubOwner}/${config.githubRepo} (${config.githubBranch})`,
    storageProvider: config.storageProvider,
    modules: ['GST Billing & PDF Vault', 'LPG Cylinder Inventory', 'Bookings & Deliveries', 'Tally XML Export', '5-Drive Cascade Failover'],
    engineeredBy: 'Wixfox Technologies (www.wixfox.com)',
    timestamp: new Date().toISOString()
  });
});

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    uptimeSeconds: process.uptime(),
    memoryUsageMB: Math.round(process.memoryUsage().rss / 1024 / 1024)
  });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/crm', crmRoutes);
app.use('/api/drive', driveRoutes);

app.use((req, res) => {
  res.status(404).json({ success: false, message: `Endpoint not found: ${req.method} ${req.url}` });
});

app.use(errorHandler);

if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`=======================================================`);
    console.log(`🔥 ${config.appName} Backend Server Running`);
    console.log(`📡 URL: http://localhost:${config.port}`);
    console.log(`🗄️  Primary Database: ${config.backendMode.toUpperCase()} (${config.githubOwner}/${config.githubRepo})`);
    console.log(`☁️  Storage Provider: ${config.storageProvider.toUpperCase()}`);
    console.log(`=======================================================`);
  });
}

module.exports = app;
