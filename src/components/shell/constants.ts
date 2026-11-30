/**
 * Costanti condivise tra server e browser. Stanno in un file NEUTRO (senza 'use client'): importate da un modulo
 * client, in un componente server diventerebbero un riferimento al codice del browser e non la stringa.
 * (Bug trovato dai test end-to-end della FASE 11: la barra laterale compressa non veniva ricordata.)
 */
export const SIDEBAR_COOKIE = 'aba_sidebar';
