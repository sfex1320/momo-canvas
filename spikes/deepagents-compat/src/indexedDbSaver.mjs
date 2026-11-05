import {
  BaseCheckpointSaver,
  WRITES_IDX_MAP,
  compareWritesSortKeys,
  copyCheckpoint,
  getCheckpointId,
  writesSortKey,
} from "@langchain/langgraph-checkpoint";

const CHECKPOINTS = "checkpoints";
const WRITES = "writes";

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  });
}

function keyFor(threadId, checkpointNs, checkpointId) {
  return JSON.stringify([threadId, checkpointNs, checkpointId]);
}

function writeKeyFor(threadId, checkpointNs, checkpointId, taskId, index) {
  return JSON.stringify([threadId, checkpointNs, checkpointId, taskId, index]);
}

function parentConfig(threadId, checkpointNs, checkpointId) {
  return checkpointId === undefined ? undefined : {
    configurable: { thread_id: threadId, checkpoint_ns: checkpointNs, checkpoint_id: checkpointId },
  };
}

/**
 * 使用 LangGraph 官方 BaseCheckpointSaver 合约的浏览器 IndexedDB saver。
 * 字节序列化仍由官方 JsonPlusSerializer 完成；本类只负责持久化记录。
 */
export class IndexedDBCheckpointSaver extends BaseCheckpointSaver {
  constructor({ dbName = "momo-deepagents-checkpoints", indexedDB: idb } = {}) {
    super();
    this.dbName = dbName;
    this.idb = idb ?? globalThis.indexedDB;
    if (!this.idb) throw new Error("IndexedDB 不可用；请在浏览器/Tauri WebView 提供 indexedDB。");
    this.dbPromise = this.open();
  }

  open() {
    return new Promise((resolve, reject) => {
      const request = this.idb.open(this.dbName, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(CHECKPOINTS)) db.createObjectStore(CHECKPOINTS, { keyPath: "key" });
        if (!db.objectStoreNames.contains(WRITES)) db.createObjectStore(WRITES, { keyPath: "key" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("IndexedDB 打开被阻塞"));
    });
  }

  async store(name, mode = "readonly") {
    const db = await this.dbPromise;
    return db.transaction(name, mode).objectStore(name);
  }

  async read(storeName, key) {
    const db = await this.dbPromise;
    const transaction = db.transaction(storeName, "readonly");
    const result = await requestResult(transaction.objectStore(storeName).get(key));
    await transactionDone(transaction);
    return result;
  }

  async all(storeName) {
    const db = await this.dbPromise;
    const transaction = db.transaction(storeName, "readonly");
    const result = await requestResult(transaction.objectStore(storeName).getAll());
    await transactionDone(transaction);
    return result;
  }

  async write(storeName, record) {
    const db = await this.dbPromise;
    const transaction = db.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).put(record);
    await transactionDone(transaction);
  }

  async tupleFor(record, requestedConfig) {
    if (!record) return undefined;
    const checkpoint = await this.serde.loadsTyped(record.checkpointType, record.checkpoint);
    const metadata = await this.serde.loadsTyped(record.metadataType, record.metadata);
    const pendingWrites = await this.pendingWrites(record.threadId, record.checkpointNs, record.checkpointId);
    const config = requestedConfig ?? {
      configurable: {
        thread_id: record.threadId,
        checkpoint_ns: record.checkpointNs,
        checkpoint_id: record.checkpointId,
      },
    };
    const tuple = { config, checkpoint, metadata, pendingWrites };
    const parent = parentConfig(record.threadId, record.checkpointNs, record.parentCheckpointId);
    if (parent) tuple.parentConfig = parent;
    return tuple;
  }

  async pendingWrites(threadId, checkpointNs, checkpointId) {
    const outerKey = keyFor(threadId, checkpointNs, checkpointId);
    const records = (await this.all(WRITES)).filter((record) => record.outerKey === outerKey);
    records.sort((a, b) => compareWritesSortKeys(
      writesSortKey(a.taskPath ?? "", a.taskId, a.index),
      writesSortKey(b.taskPath ?? "", b.taskId, b.index),
    ));
    return Promise.all(records.map(async (record) => [
      record.taskId,
      record.channel,
      await this.serde.loadsTyped(record.valueType, record.value),
    ]));
  }

  async getTuple(config) {
    const threadId = config.configurable?.thread_id;
    const checkpointNs = config.configurable?.checkpoint_ns ?? "";
    let checkpointId = getCheckpointId(config);
    let record;
    if (checkpointId) {
      record = await this.read(CHECKPOINTS, keyFor(threadId, checkpointNs, checkpointId));
      return this.tupleFor(record, config);
    }
    const records = (await this.all(CHECKPOINTS)).filter((entry) =>
      entry.threadId === threadId && entry.checkpointNs === checkpointNs,
    );
    records.sort((a, b) => b.checkpointId.localeCompare(a.checkpointId));
    record = records[0];
    return this.tupleFor(record);
  }

  async *list(config, options = {}) {
    const { before, limit, filter } = options;
    const threadId = config.configurable?.thread_id;
    const checkpointNs = config.configurable?.checkpoint_ns;
    const checkpointId = config.configurable?.checkpoint_id;
    let remaining = limit;
    const records = (await this.all(CHECKPOINTS)).filter((entry) =>
      (threadId === undefined || entry.threadId === threadId)
      && (checkpointNs === undefined || entry.checkpointNs === checkpointNs)
      && (!checkpointId || entry.checkpointId === checkpointId)
      && (!before?.configurable?.checkpoint_id || entry.checkpointId < before.configurable.checkpoint_id),
    );
    records.sort((a, b) => b.checkpointId.localeCompare(a.checkpointId));
    for (const record of records) {
      if (remaining !== undefined && remaining <= 0) break;
      const tuple = await this.tupleFor(record);
      if (filter && !Object.entries(filter).every(([key, value]) => tuple.metadata?.[key] === value)) continue;
      yield tuple;
      if (remaining !== undefined) remaining -= 1;
    }
  }

  async put(config, checkpoint, metadata) {
    const threadId = config.configurable?.thread_id;
    const checkpointNs = config.configurable?.checkpoint_ns ?? "";
    if (threadId === undefined) throw new Error("IndexedDBCheckpointSaver.put 需要 configurable.thread_id");
    const prepared = copyCheckpoint(checkpoint);
    const [[checkpointType, serializedCheckpoint], [metadataType, serializedMetadata]] = await Promise.all([
      this.serde.dumpsTyped(prepared),
      this.serde.dumpsTyped(metadata),
    ]);
    await this.write(CHECKPOINTS, {
      key: keyFor(threadId, checkpointNs, checkpoint.id),
      threadId,
      checkpointNs,
      checkpointId: checkpoint.id,
      parentCheckpointId: config.configurable?.checkpoint_id,
      checkpointType,
      checkpoint: serializedCheckpoint,
      metadataType,
      metadata: serializedMetadata,
    });
    return { configurable: { thread_id: threadId, checkpoint_ns: checkpointNs, checkpoint_id: checkpoint.id } };
  }

  async putWrites(config, writes, taskId, taskPath = "") {
    const threadId = config.configurable?.thread_id;
    const checkpointNs = config.configurable?.checkpoint_ns ?? "";
    const checkpointId = config.configurable?.checkpoint_id;
    if (threadId === undefined || checkpointId === undefined) {
      throw new Error("IndexedDBCheckpointSaver.putWrites 需要 thread_id 和 checkpoint_id");
    }
    const outerKey = keyFor(threadId, checkpointNs, checkpointId);
    for (const [index, [channel, value]] of writes.entries()) {
      const writeIndex = WRITES_IDX_MAP[channel] || index;
      const key = writeKeyFor(threadId, checkpointNs, checkpointId, taskId, writeIndex);
      if (writeIndex >= 0 && await this.read(WRITES, key)) continue;
      const [valueType, serializedValue] = await this.serde.dumpsTyped(value);
      await this.write(WRITES, {
        key,
        outerKey,
        taskId,
        index: writeIndex,
        channel,
        valueType,
        value: serializedValue,
        taskPath,
      });
    }
  }

  async deleteThread(threadId) {
    for (const storeName of [CHECKPOINTS, WRITES]) {
      const records = (await this.all(storeName)).filter((record) => record.threadId === threadId
        || (storeName === WRITES && JSON.parse(record.key)[0] === threadId));
      const db = await this.dbPromise;
      const transaction = db.transaction(storeName, "readwrite");
      for (const record of records) transaction.objectStore(storeName).delete(record.key);
      await transactionDone(transaction);
    }
  }

  async close() {
    const db = await this.dbPromise;
    db.close();
  }
}
