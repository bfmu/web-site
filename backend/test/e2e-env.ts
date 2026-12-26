// Runs before AppModule is imported. Values already present in process.env win
// over backend/.env, so the e2e suite never uses real credentials or data.
const uri = process.env.E2E_MONGODB_URI || 'mongodb://localhost:27017/blog_e2e';

// The suite drops its database, so refuse anything that is not disposable.
const databaseName = new URL(uri).pathname.slice(1);
if (!databaseName.endsWith('_e2e')) {
  throw new Error(
    `E2E_MONGODB_URI must point to a database ending in "_e2e", got "${databaseName}"`,
  );
}

Object.assign(process.env, {
  MONGODB_URI: uri,
  JWT_SECRET: 'e2e-jwt-secret',
  JWT_REFRESH_SECRET: 'e2e-jwt-refresh-secret',
  ENCRYPTION_KEY: 'e2e-encryption-key-32-characters',
  SUPER_ADMIN_SECRET: '',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  GITHUB_CLIENT_ID: '',
  GITHUB_CLIENT_SECRET: '',
  SPOTIFY_CLIENT_ID: '',
  SPOTIFY_CLIENT_SECRET: '',
  SPOTIFY_REFRESH_TOKEN: '',
});
