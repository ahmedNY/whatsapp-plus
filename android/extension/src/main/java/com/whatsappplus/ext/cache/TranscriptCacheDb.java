package com.whatsappplus.ext.cache;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

/**
 * Local SQLite cache for transcribed voice notes inside WhatsApp's private data directory.
 */
public final class TranscriptCacheDb extends SQLiteOpenHelper {
    private static final String DB_NAME = "whatsapp_plus_cache.db";
    private static final int DB_VERSION = 1;
    private static final String TABLE = "transcripts";

    public static final class CacheEntry {
        public final String key;
        public final String transcript;
        public final String summary;
        public final String provider;
        public final String model;
        public final long createdAt;

        public CacheEntry(String key, String transcript, String summary, String provider, String model, long createdAt) {
            this.key = key;
            this.transcript = transcript;
            this.summary = summary;
            this.provider = provider;
            this.model = model;
            this.createdAt = createdAt;
        }
    }

    public TranscriptCacheDb(Context context) {
        super(context.getApplicationContext(), DB_NAME, null, DB_VERSION);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL(
                "CREATE TABLE IF NOT EXISTS " + TABLE + " (" +
                        "cache_key TEXT PRIMARY KEY," +
                        "transcript TEXT NOT NULL," +
                        "summary TEXT," +
                        "provider TEXT," +
                        "model TEXT," +
                        "created_at INTEGER NOT NULL" +
                        ")"
        );
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        // v1 initial schema
    }

    public synchronized CacheEntry get(String key) {
        if (key == null || key.isEmpty()) return null;
        try (Cursor c = getReadableDatabase().query(
                TABLE,
                new String[]{"cache_key", "transcript", "summary", "provider", "model", "created_at"},
                "cache_key = ?",
                new String[]{key},
                null, null, null)) {
            if (c.moveToFirst()) {
                return new CacheEntry(
                        c.getString(0),
                        c.getString(1),
                        c.isNull(2) ? null : c.getString(2),
                        c.getString(3),
                        c.getString(4),
                        c.getLong(5)
                );
            }
        } catch (Throwable ignored) {
        }
        return null;
    }

    public synchronized CacheEntry getLatest() {
        try (Cursor c = getReadableDatabase().query(
                TABLE,
                new String[]{"cache_key", "transcript", "summary", "provider", "model", "created_at"},
                null, null, null, null, "created_at DESC", "1")) {
            if (c.moveToFirst()) {
                return new CacheEntry(
                        c.getString(0),
                        c.getString(1),
                        c.isNull(2) ? null : c.getString(2),
                        c.getString(3),
                        c.getString(4),
                        c.getLong(5)
                );
            }
        } catch (Throwable ignored) {
        }
        return null;
    }

    public synchronized void put(String key, String transcript, String summary, String provider, String model) {
        if (key == null || key.isEmpty() || transcript == null) return;
        try {
            ContentValues cv = new ContentValues();
            cv.put("cache_key", key);
            cv.put("transcript", transcript);
            cv.put("summary", summary);
            cv.put("provider", provider);
            cv.put("model", model);
            cv.put("created_at", System.currentTimeMillis());
            getWritableDatabase().insertWithOnConflict(TABLE, null, cv, SQLiteDatabase.CONFLICT_REPLACE);
        } catch (Throwable ignored) {
        }
    }

    public synchronized int clearAll() {
        try {
            return getWritableDatabase().delete(TABLE, null, null);
        } catch (Throwable ignored) {
            return 0;
        }
    }
}
