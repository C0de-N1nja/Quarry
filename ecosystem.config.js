module.exports = {
  apps: [
    {
      name: 'quarry-api',
      cwd: './server',
      script: 'server.js',
      instances: 1,
      autorestart: true,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        PORT: process.env.PORT || 5000
      }
    },
    {
      name: 'quarry-web',
      cwd: './client',
      script: 'node_modules/.bin/next',
      args: 'start -H 0.0.0.0 -p 3000',
      instances: 1,
      autorestart: true,
      max_memory_restart: '700M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000
      }
    }
  ]
};
