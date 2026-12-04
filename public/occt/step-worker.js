/* Classic Web Worker for OpenCascade (occt-import-js) STEP / IGES / BREP parsing */
importScripts('/occt/occt-import-js.js');

let occtPromise = null;
let currentJobId = null;

function getOcct() {
  if (!occtPromise) {
    occtPromise = occtimportjs({
      locateFile: function (path) {
        if (path.endsWith('.wasm')) {
          return '/occt/' + path;
        }
        return path;
      },
      onAbort: function (reason) {
        occtPromise = null;
        if (currentJobId !== null) {
          self.postMessage({
            id: currentJobId,
            type: 'error',
            error:
              'OpenCascade WASM ran out of memory (browser 2 GB limit) while parsing this assembly. Try Coarse tessellation or a native desktop viewer (e.g. Mayo). Detail: ' +
              String(reason || 'abort'),
          });
          currentJobId = null;
        }
      },
    }).catch(function (err) {
      occtPromise = null;
      throw err;
    });
  }
  return occtPromise;
}

function packTransferableMeshArrays(result, occt) {
  if (!result || !Array.isArray(result.meshes)) return [];
  const wasmBuf = occt && occt.HEAPU8 ? occt.HEAPU8.buffer : null;
  const transferSet = new Set();

  for (let i = 0; i < result.meshes.length; i++) {
    const mesh = result.meshes[i];
    if (!mesh || !mesh.attributes) continue;

    const pos = mesh.attributes.position;
    if (pos && pos.array) {
      if (!(pos.array instanceof Float32Array) || pos.array.buffer === wasmBuf) {
        pos.array = new Float32Array(pos.array);
      }
      if (pos.array.buffer && pos.array.buffer.byteLength > 0) {
        transferSet.add(pos.array.buffer);
      }
    }

    const norm = mesh.attributes.normal;
    if (norm && norm.array) {
      if (!(norm.array instanceof Float32Array) || norm.array.buffer === wasmBuf) {
        norm.array = new Float32Array(norm.array);
      }
      if (norm.array.buffer && norm.array.buffer.byteLength > 0) {
        transferSet.add(norm.array.buffer);
      }
    }

    if (mesh.index && mesh.index.array) {
      if (!(mesh.index.array instanceof Uint32Array) || mesh.index.array.buffer === wasmBuf) {
        mesh.index.array = new Uint32Array(mesh.index.array);
      }
      if (mesh.index.array.buffer && mesh.index.array.buffer.byteLength > 0) {
        transferSet.add(mesh.index.array.buffer);
      }
    }
  }

  return Array.from(transferSet);
}

self.onmessage = async function (ev) {
  const { id, format, buffer, params } = ev.data || {};
  currentJobId = id;
  try {
    self.postMessage({ id, type: 'progress', stage: 'initializing', progress: 25 });
    const occt = await getOcct();

    self.postMessage({ id, type: 'progress', stage: 'parsing', progress: 55 });
    let bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const result = occt.ReadFile(format, bytes, params || null);
    bytes = null;

    if (!result || !result.success) {
      currentJobId = null;
      self.postMessage({
        id,
        type: 'error',
        error: 'Failed to parse ' + String(format || 'CAD').toUpperCase() + ' file.',
      });
      return;
    }

    self.postMessage({ id, type: 'progress', stage: 'building', progress: 88 });
    const transferList = packTransferableMeshArrays(result, occt);
    currentJobId = null;
    self.postMessage({ id, type: 'result', result }, transferList);
  } catch (err) {
    currentJobId = null;
    const rawMsg = err && err.message ? err.message : String(err || 'Unknown OCCT worker error');
    const isOom =
      /out of memory|abort|memory access out of bounds|RangeError/i.test(rawMsg);
    if (/abort/i.test(rawMsg)) {
      occtPromise = null;
    }
    self.postMessage({
      id,
      type: 'error',
      error: isOom
        ? 'OpenCascade WASM exceeded browser memory limits (2 GB) on this file. Try Coarse tessellation or a native desktop viewer.'
        : rawMsg,
    });
  }
};
