import { readFile, writeFile } from 'node:fs/promises';

await writeFile('styles.css', await readFile('src/styles.css', 'utf8'));
