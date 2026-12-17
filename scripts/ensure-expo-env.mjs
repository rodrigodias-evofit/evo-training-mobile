import { existsSync, writeFileSync } from 'node:fs';

// Num clone novo o arquivo não existe: só o `expo start` o cria, e o `tsc` precisa dele.
if (!existsSync('expo-env.d.ts')) writeFileSync('expo-env.d.ts', '/// <reference types="expo/types" />\n');
