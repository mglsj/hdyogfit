import prettier from 'eslint-config-prettier';
import path from 'node:path';
import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import { defineConfig, includeIgnoreFile } from 'eslint/config';
import globals from 'globals';
import ts from 'typescript-eslint';

const gitignorePath = path.resolve(import.meta.dirname, '.gitignore');

export default defineConfig(
	includeIgnoreFile(gitignorePath),
	{
		// Installed agent skills and generated shadcn-svelte components are not ours to lint.
		ignores: ['.agents/**', '.claude/**', 'src/lib/components/ui/**']
	},
	js.configs.recommended,
	ts.configs.recommendedTypeChecked,
	svelte.configs.recommended,
	prettier,
	svelte.configs.prettier,
	{
		languageOptions: {
			parserOptions: { projectService: true },
			globals: { ...globals.browser, ...globals.node }
		},
		rules: {
			// typescript-eslint strongly recommend that you do not use the no-undef lint rule on TypeScript projects.
			// see: https://typescript-eslint.io/troubleshooting/faqs/eslint/#i-get-errors-from-the-no-undef-rule-about-global-variables-not-being-defined-even-though-there-are-no-typescript-errors
			'no-undef': 'off'
		}
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
		languageOptions: {
			parserOptions: {
				projectService: true,
				extraFileExtensions: ['.svelte'],
				parser: ts.parser
			}
		}
	},
	{
		// Tooling and browser tests sit outside the app's TypeScript project.
		files: ['e2e/**', 'scripts/**', '*.config.ts'],
		extends: [ts.configs.disableTypeChecked]
	},
	{
		files: ['**/*.spec.ts'],
		// Vitest's asymmetric matchers (expect.objectContaining) are typed as any.
		rules: { '@typescript-eslint/no-unsafe-assignment': 'off' }
	},
	{
		rules: {
			// The app is always served from the site root, so plain '/members/...' links are correct.
			'svelte/no-navigation-without-resolve': 'off'
		}
	}
);
