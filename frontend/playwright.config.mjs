import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
import path from 'node:path'

const hasEdge = existsSync(path.join(process.env['ProgramFiles(x86)']||'', 'Microsoft/Edge/Application/msedge.exe'))
export default defineConfig({
  testDir:'./tests',testMatch:'**/*.spec.mjs',workers:1,timeout:45000,
  expect:{timeout:8000},reporter:'list',
  use:{baseURL:'http://127.0.0.1:4312',channel:hasEdge?'msedge':undefined,actionTimeout:8000,
    viewport:{width:1366,height:880},screenshot:'only-on-failure',trace:'retain-on-failure'}
})
