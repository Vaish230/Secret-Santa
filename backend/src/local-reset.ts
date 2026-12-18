import { LOCAL_DATA_FILE, LocalDocumentStore } from './shared/local-document-store';

await new LocalDocumentStore().reset();
console.log(`Local test data reset and reseeded at ${LOCAL_DATA_FILE}`);
