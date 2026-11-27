/**
 * Campus Synq — Native BSON Database Cloning & Verification Engine
 *
 * Clones the entire source MongoDB database ('campus_synq') into 'CSV2',
 * preserving all BSON types, ObjectIds, Dates, nested arrays, references,
 * collection options, and index specifications.
 *
 * Verifies document counts, index definitions, and SHA-256 BSON binary content integrity.
 */

const { MongoClient, BSON } = require('mongodb');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Safe connection string resolution without logging credentials
const SOURCE_DB_NAME = process.env.SOURCE_DB_NAME || 'campus_synq';
const TARGET_DB_NAME = 'CSV2';
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/campus_synq';

// Extract base connection string (host + port + options) safely
const getBaseUri = (uri) => {
  try {
    const parsed = new URL(uri);
    return `${parsed.protocol}//${parsed.username ? parsed.username + ':***@' : ''}${parsed.host}`;
  } catch {
    return 'mongodb://127.0.0.1:27017';
  }
};

/**
 * Calculate SHA-256 cumulative hash of all documents in a collection,
 * sorted deterministically by _id.
 */
const calculateCollectionBsonHash = async (collection) => {
  const cursor = collection.find({}).sort({ _id: 1 });
  const hasher = crypto.createHash('sha256');
  let docCount = 0;

  for await (const doc of cursor) {
    const bsonBuffer = BSON.serialize(doc);
    hasher.update(bsonBuffer);
    docCount++;
  }

  return {
    docCount,
    hash: docCount > 0 ? hasher.digest('hex') : 'EMPTY_COLLECTION_HASH_0'
  };
};

/**
 * Main migration execution
 */
const cloneAndVerifyDatabase = async () => {
  const startTime = Date.now();
  console.log(`================================================================`);
  console.log(` Campus Synq — Autonomous Database Cloning & Migration Engine`);
  console.log(` Source Database: ${SOURCE_DB_NAME}`);
  console.log(` Target Database: ${TARGET_DB_NAME}`);
  console.log(` Timestamp:       ${new Date().toISOString()}`);
  console.log(`================================================================\n`);

  // Parse connection URI safely
  const uriToConnect = MONGODB_URI.startsWith('mongodb+srv://')
    ? MONGODB_URI
    : 'mongodb://127.0.0.1:27017';

  const client = new MongoClient(uriToConnect, {
    connectTimeoutMS: 10000,
    serverSelectionTimeoutMS: 10000
  });

  try {
    await client.connect();
    console.log(`[Phase 1] Connected to MongoDB cluster safely.`);

    const admin = client.db().admin();
    const listDbsResult = await admin.listDatabases();
    const existingDbs = listDbsResult.databases.map((d) => d.name);

    console.log(`[Phase 1] Cluster database inventory check:`);
    console.log(`  - Source DB (${SOURCE_DB_NAME}) exists: ${existingDbs.includes(SOURCE_DB_NAME)}`);
    console.log(`  - Target DB (${TARGET_DB_NAME}) exists: ${existingDbs.includes(TARGET_DB_NAME)}`);

    if (!existingDbs.includes(SOURCE_DB_NAME)) {
      throw new Error(`Critical Error: Source database '${SOURCE_DB_NAME}' was not found on the MongoDB server!`);
    }

    const sourceDb = client.db(SOURCE_DB_NAME);
    const targetDb = client.db(TARGET_DB_NAME);

    // Phase 1: Check if target DB already contains collections or data
    if (existingDbs.includes(TARGET_DB_NAME)) {
      const targetExistingCols = await targetDb.listCollections().toArray();
      let targetDocCount = 0;
      for (const col of targetExistingCols) {
        targetDocCount += await targetDb.collection(col.name).countDocuments();
      }

      if (targetDocCount > 0) {
        throw new Error(
          `Safety Halt: Target database '${TARGET_DB_NAME}' already exists and contains ${targetDocCount} documents across ${targetExistingCols.length} collections. Per safety protocol, will not overwrite automatically.`
        );
      } else {
        console.log(`[Phase 1] Target DB '${TARGET_DB_NAME}' exists but is empty. Proceeding safely.`);
      }
    }

    // Phase 2: Inventory source collections
    const sourceCollections = await sourceDb.listCollections().toArray();
    console.log(`\n[Phase 2] Source Database Inventory: Found ${sourceCollections.length} collections.`);

    const migrationResults = [];

    // Phase 3: Copy each collection with documents and indexes
    console.log(`\n[Phase 3] Starting Cloning Process into '${TARGET_DB_NAME}'...`);

    for (const colInfo of sourceCollections) {
      const colName = colInfo.name;
      console.log(`\n--> Processing collection: [${colName}]`);
      const srcCol = sourceDb.collection(colName);
      const tgtCol = targetDb.collection(colName);

      // 1. Recreate collection options (if any)
      const options = colInfo.options || {};
      const existsInTarget = (await targetDb.listCollections({ name: colName }).toArray()).length > 0;
      if (!existsInTarget) {
        await targetDb.createCollection(colName, options);
      }

      // 2. Fetch all documents in native BSON form
      const docs = await srcCol.find({}).toArray();
      console.log(`    Read ${docs.length} BSON documents from source.`);

      if (docs.length > 0) {
        const insertRes = await tgtCol.insertMany(docs, { ordered: true });
        console.log(`    Inserted ${insertRes.insertedCount} documents into target '${TARGET_DB_NAME}.${colName}'.`);
      } else {
        console.log(`    Collection is empty; schema/collection created in '${TARGET_DB_NAME}'.`);
      }

      // 3. Recreate custom indexes
      const srcIndexes = await srcCol.indexes();
      const customIndexes = srcIndexes.filter((idx) => idx.name !== '_id_');
      let createdIndexCount = 0;

      for (const idx of customIndexes) {
        const { v, ns, ...indexSpecs } = idx;
        const key = indexSpecs.key;
        delete indexSpecs.key;

        try {
          await tgtCol.createIndex(key, indexSpecs);
          createdIndexCount++;
        } catch (idxErr) {
          console.warn(`    Warning: Failed to create index '${idx.name}': ${idxErr.message}`);
        }
      }
      console.log(`    Recreated ${createdIndexCount} of ${customIndexes.length} custom index(es).`);
    }

    // Phase 4: Full verification of the clone
    console.log(`\n================================================================`);
    console.log(`[Phase 4] Verifying Clone Integrity (Source vs Target)...`);
    console.log(`================================================================\n`);

    let allCountsMatch = true;
    let allIndexesMatch = true;
    let allHashesMatch = true;
    let totalSourceDocs = 0;
    let totalTargetDocs = 0;

    for (const colInfo of sourceCollections) {
      const colName = colInfo.name;
      const srcCol = sourceDb.collection(colName);
      const tgtCol = targetDb.collection(colName);

      const srcCount = await srcCol.countDocuments();
      const tgtCount = await tgtCol.countDocuments();
      totalSourceDocs += srcCount;
      totalTargetDocs += tgtCount;

      const srcIndexes = await srcCol.indexes();
      const tgtIndexes = await tgtCol.indexes();

      const countMatches = srcCount === tgtCount;
      if (!countMatches) allCountsMatch = false;

      const srcIndexNames = srcIndexes.map((i) => i.name).sort();
      const tgtIndexNames = tgtIndexes.map((i) => i.name).sort();
      const indexesMatch = JSON.stringify(srcIndexNames) === JSON.stringify(tgtIndexNames);
      if (!indexesMatch) allIndexesMatch = false;

      // Hash comparison
      const srcHashRes = await calculateCollectionBsonHash(srcCol);
      const tgtHashRes = await calculateCollectionBsonHash(tgtCol);
      const hashMatches = srcHashRes.hash === tgtHashRes.hash;
      if (!hashMatches) allHashesMatch = false;

      // ID set comparison
      const srcIds = await srcCol.find({}, { projection: { _id: 1 } }).sort({ _id: 1 }).toArray();
      const tgtIds = await tgtCol.find({}, { projection: { _id: 1 } }).sort({ _id: 1 }).toArray();
      const idsMatch =
        srcIds.length === tgtIds.length &&
        srcIds.every((doc, i) => doc._id.toString() === tgtIds[i]._id.toString());

      migrationResults.push({
        collection: colName,
        sourceCount: srcCount,
        targetCount: tgtCount,
        countMatches,
        sourceIndexes: srcIndexes.length,
        targetIndexes: tgtIndexes.length,
        indexesMatch,
        sourceBsonHash: srcHashRes.hash.substring(0, 16) + '...',
        targetBsonHash: tgtHashRes.hash.substring(0, 16) + '...',
        contentHashMatches: hashMatches,
        documentIdsMatch: idsMatch
      });
    }

    console.table(
      migrationResults.map((r) => ({
        Collection: r.collection,
        'Src Count': r.sourceCount,
        'Tgt Count': r.targetCount,
        'Count Match': r.countMatches ? 'PASS' : 'FAIL',
        'Idx Match': r.indexesMatch ? 'PASS' : 'FAIL',
        'BSON Hash Match': r.contentHashMatches ? 'PASS' : 'FAIL',
        'IDs Match': r.documentIdsMatch ? 'PASS' : 'FAIL'
      }))
    );

    const durationSec = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`\n================================================================`);
    console.log(` Total Collections Cloned: ${sourceCollections.length}`);
    console.log(` Total Source Documents:   ${totalSourceDocs}`);
    console.log(` Total Target Documents:   ${totalTargetDocs}`);
    console.log(` All Counts Match:         ${allCountsMatch}`);
    console.log(` All Indexes Match:        ${allIndexesMatch}`);
    console.log(` All Content Hashes Match: ${allHashesMatch}`);
    console.log(` Duration:                 ${durationSec}s`);
    console.log(`================================================================\n`);

    if (!allCountsMatch || !allIndexesMatch || !allHashesMatch) {
      throw new Error('Integrity verification failed! Discrepancy detected between source and target database.');
    }

    console.log(`[SUCCESS] Database '${SOURCE_DB_NAME}' cloned into '${TARGET_DB_NAME}' with 100% verified fidelity!`);

    return {
      success: true,
      sourceDb: SOURCE_DB_NAME,
      targetDb: TARGET_DB_NAME,
      totalCollections: sourceCollections.length,
      totalDocuments: totalTargetDocs,
      allCountsMatch,
      allIndexesMatch,
      allHashesMatch,
      durationSec,
      results: migrationResults
    };
  } finally {
    await client.close();
  }
};

if (require.main === module) {
  cloneAndVerifyDatabase()
    .then((res) => {
      process.exit(0);
    })
    .catch((err) => {
      console.error('\n[FATAL ERROR]:', err.message);
      process.exit(1);
    });
}

module.exports = { cloneAndVerifyDatabase };
