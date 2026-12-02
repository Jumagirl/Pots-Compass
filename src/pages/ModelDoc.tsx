import React from 'react';
// @ts-ignore – wird von esbuild als Text geladen
import md from '../../MODELL.md';
import { marked } from 'marked';

const html = marked.parse(md as string, { async: false }) as string;
export function ModelDoc() { return <div className="doc" dangerouslySetInnerHTML={{ __html: html }} />; }
