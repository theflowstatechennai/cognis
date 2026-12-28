/**
 * Lets a test import components that import pictures: Vite turns those into URLs, Node
 * cannot read them. Import this before the component.
 */
import Module from 'node:module';

const extensions = (Module as unknown as { _extensions: Record<string, (m: { exports: unknown }) => void> })._extensions;
for (const type of ['.png', '.webp', '.svg']) extensions[type] = (m) => { m.exports = { __esModule: true, default: 'asset' }; };
