import js from '@eslint/js';

export default [
    { ignores: ['node_modules/', 'output/', 'build_rpm/'] },
    js.configs.recommended,
    {
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: {
                // Fournis par GJS et GNOME Shell
                console: 'readonly',
                global: 'readonly',
                log: 'readonly',
                logError: 'readonly',
                TextDecoder: 'readonly',
                TextEncoder: 'readonly',
                setTimeout: 'readonly',
                clearTimeout: 'readonly',
            },
        },
        rules: {
            eqeqeq: ['error', 'smart'],
            'no-empty': ['error', { allowEmptyCatch: true }],
            'no-unused-vars': ['error', {
                argsIgnorePattern: '^_',
                caughtErrorsIgnorePattern: '^_',
                varsIgnorePattern: '^_',
            }],
        },
    },
];
