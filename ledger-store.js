import { validLedger } from "./cash-model.js";

const storeName = "lancamentos";
const entriesKey = "extrato";
let connection;

function openDatabase() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open("fluxo-de-caixa", 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("O armazenamento está em uso em outra aba."));
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          connection = null;
        };
        resolve(database);
      };
    });
  }
  return connection;
}

async function withLedger(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);
    const read = store.get(entriesKey);
    let result;
    let error;

    read.onsuccess = () => {
      try {
        result = operation(store, read.result);
      } catch (cause) {
        error = cause;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(error ?? transaction.error ?? new Error("Falha ao gravar os dados."));
  });
}

export function readLedger() {
  return withLedger("readonly", (_store, entries) => entries);
}

export function updateLedger(fallback, change) {
  return withLedger("readwrite", (store, snapshot) => {
    const latest = validLedger(snapshot) ? snapshot : fallback;
    const next = change(latest);
    if (next === null) return { status: "changed", entries: latest };
    if (!validLedger(next)) return { status: "invalid", entries: latest };

    store.put(next, entriesKey);
    return { status: "saved", entries: next };
  });
}
