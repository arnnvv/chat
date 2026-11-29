export const DB_NAME = "chat-crypto-v2";
export const DB_VERSION = 3;
// Protocol v1 keys and messages; nothing can use them any more.
const RETIRED_DB_NAME = "chat-crypto-db";
export const CONFIG_STORE_NAME = "device-config";
export const IDENTITY_KEY_STORE_NAME = "identity-keys";
export const SIGNED_PREKEY_STORE_NAME = "signed-prekeys";
export const ONE_TIME_PREKEY_STORE_NAME = "one-time-prekeys";
export const RATCHET_SESSION_STORE_NAME = "ratchet-sessions";
export const MESSAGE_CACHE_STORE_NAME = "message-cache";
export const OUTBOX_STORE_NAME = "outbox";
export const TRUSTED_DEVICE_STORE_NAME = "trusted-devices";
export const TRUSTED_PASSKEY_STORE_NAME = "trusted-passkeys";

let db: IDBDatabase | null = null;

const upgradeCryptoDB = (dbInstance: IDBDatabase): void => {
  if (!dbInstance.objectStoreNames.contains(CONFIG_STORE_NAME)) {
    dbInstance.createObjectStore(CONFIG_STORE_NAME);
  }

  if (!dbInstance.objectStoreNames.contains(IDENTITY_KEY_STORE_NAME)) {
    dbInstance.createObjectStore(IDENTITY_KEY_STORE_NAME);
  }

  if (!dbInstance.objectStoreNames.contains(SIGNED_PREKEY_STORE_NAME)) {
    const store = dbInstance.createObjectStore(SIGNED_PREKEY_STORE_NAME, {
      keyPath: "id",
    });
    store.createIndex("isActive", "isActive", { unique: false });
  }

  if (!dbInstance.objectStoreNames.contains(ONE_TIME_PREKEY_STORE_NAME)) {
    dbInstance.createObjectStore(ONE_TIME_PREKEY_STORE_NAME, {
      keyPath: "id",
    });
  }

  if (!dbInstance.objectStoreNames.contains(RATCHET_SESSION_STORE_NAME)) {
    dbInstance.createObjectStore(RATCHET_SESSION_STORE_NAME, {
      keyPath: "remoteDeviceId",
    });
  }

  if (!dbInstance.objectStoreNames.contains(MESSAGE_CACHE_STORE_NAME)) {
    const store = dbInstance.createObjectStore(MESSAGE_CACHE_STORE_NAME, {
      keyPath: "id",
    });
    store.createIndex("messageId", "messageId", { unique: false });
  }

  if (!dbInstance.objectStoreNames.contains(OUTBOX_STORE_NAME)) {
    dbInstance.createObjectStore(OUTBOX_STORE_NAME, { keyPath: "id" });
  }

  if (!dbInstance.objectStoreNames.contains(TRUSTED_DEVICE_STORE_NAME)) {
    dbInstance.createObjectStore(TRUSTED_DEVICE_STORE_NAME, {
      keyPath: "deviceId",
    });
  }

  if (!dbInstance.objectStoreNames.contains(TRUSTED_PASSKEY_STORE_NAME)) {
    dbInstance.createObjectStore(TRUSTED_PASSKEY_STORE_NAME, {
      keyPath: "userId",
    });
  }
};

export const getCryptoDB = (): Promise<IDBDatabase> => {
  if (db) {
    return Promise.resolve(db);
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      reject(new Error("Failed to open IndexedDB."));
    };

    request.onsuccess = () => {
      const opened = request.result;
      // Don't block another tab that needs to upgrade the schema.
      opened.onversionchange = () => {
        opened.close();
        db = null;
      };
      db = opened;
      indexedDB.deleteDatabase(RETIRED_DB_NAME);
      resolve(opened);
    };

    request.onupgradeneeded = (event) => {
      const target = event.target as IDBOpenDBRequest | null;
      if (!target) return;
      upgradeCryptoDB(target.result);
    };
  });
};

export const performTransaction = async <T>(
  storeName: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> => {
  const dbInstance = await getCryptoDB();

  return new Promise((resolve, reject) => {
    const transaction = dbInstance.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);
    const request = action(store);

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
};

export const cryptoStore = {
  saveDeviceId: async (deviceId: string): Promise<void> => {
    await performTransaction(CONFIG_STORE_NAME, "readwrite", (store) =>
      store.put(deviceId, "deviceId"),
    );
  },

  getDeviceId: async (): Promise<string | undefined> => {
    return await performTransaction(CONFIG_STORE_NAME, "readonly", (store) =>
      store.get("deviceId"),
    );
  },

  /** Whose keys these are, so another account can't end up using them. */
  saveOwner: async (userId: number): Promise<void> => {
    await performTransaction(CONFIG_STORE_NAME, "readwrite", (store) =>
      store.put(userId, "owner"),
    );
  },

  getOwner: async (): Promise<number | null> => {
    const value: unknown = await performTransaction(
      CONFIG_STORE_NAME,
      "readonly",
      (store) => store.get("owner"),
    );
    return typeof value === "number" ? value : null;
  },

  saveSyncCursor: async (messageId: number): Promise<void> => {
    await performTransaction(CONFIG_STORE_NAME, "readwrite", (store) =>
      store.put(messageId, "syncCursor"),
    );
  },

  getSyncCursor: async (): Promise<number> => {
    const value: unknown = await performTransaction(
      CONFIG_STORE_NAME,
      "readonly",
      (store) => store.get("syncCursor"),
    );
    return typeof value === "number" ? value : 0;
  },
};
