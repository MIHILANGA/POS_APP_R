/**
 * Quick test to verify AsyncStorage key consistency across services
 */

const fs = require('fs');
const path = require('path');

// Function to scan files for AsyncStorage keys
function scanForAsyncStorageKeys(dirPath) {
  const results = {};
  
  function scanFile(filePath) {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const matches = content.match(/AsyncStorage\.getItem\(['"`]([^'"`]+)['"`]\)/g);
      if (matches) {
        matches.forEach(match => {
          const key = match.match(/['"`]([^'"`]+)['"`]/)[1];
          if (!results[key]) results[key] = [];
          results[key].push(path.relative(process.cwd(), filePath));
        });
      }
    } catch (err) {
      // Ignore errors
    }
  }
  
  function scanDirectory(dir) {
    try {
      const items = fs.readdirSync(dir);
      for (const item of items) {
        const fullPath = path.join(dir, item);
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory() && !item.startsWith('.') && item !== 'node_modules') {
          scanDirectory(fullPath);
        } else if (item.endsWith('.ts') || item.endsWith('.tsx') || item.endsWith('.js')) {
          scanFile(fullPath);
        }
      }
    } catch (err) {
      // Ignore errors
    }
  }
  
  scanDirectory(dirPath);
  return results;
}

// Scan the src directory
const keys = scanForAsyncStorageKeys('./src');

console.log('📊 AsyncStorage Keys Analysis:');
console.log('================================');

Object.entries(keys).forEach(([key, files]) => {
  console.log(`\n🔑 Key: "${key}"`);
  console.log(`   Files: ${files.join(', ')}`);
});

// Look for potential issues
const sessionKeys = Object.keys(keys).filter(key => 
  key.includes('server') || 
  key.includes('session') || 
  key.includes('address') ||
  key.includes('login')
);

console.log('\n🔍 Session-related keys:');
sessionKeys.forEach(key => {
  console.log(`   - ${key} (used in ${keys[key].length} files)`);
});

console.log('\n✅ Analysis complete!');