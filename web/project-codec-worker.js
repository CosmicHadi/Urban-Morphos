import { archiveGraph, restoreArchiveGraph } from './study-archive.js';
import { restoreSavedProject } from './saved-project-codec.js';
self.onmessage = async ({ data }) => {
  try {
    let value;
    if (data.action === 'encode') {
      const graph = archiveGraph(data.value),
        encoder = new TextEncoder();
      let index = -1,
        bytes = 0;
      const stream = new ReadableStream({
        pull(controller) {
          if (index >= graph.nodes.length) {
            controller.close();
            return;
          }
          let text = '';
          do {
            const record =
              index < 0
                ? { format: 'urban-morphos-graph-lines-1', entry: graph.entry }
                : graph.nodes[index];
            index++;
            text += JSON.stringify(record) + '\n';
          } while (index < graph.nodes.length && text.length < 262144);
          const part = encoder.encode(text);
          bytes += part.length;
          if (bytes > 2 * 1024 * 1024 * 1024) {
            controller.error(Error('Study archive exceeds the 2 GB portable limit.'));
            return;
          }
          controller.enqueue(part);
        },
      });
      value = await new Response(stream.pipeThrough(new CompressionStream('gzip'))).blob();
    } else {
      const blob = data.value instanceof Blob ? data.value : new Blob([data.value]),
        reader = blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader(),
        decoder = new TextDecoder(),
        nodes = [];
      let buffer = '',
        header = null,
        bytes = 0,
        mode = null;
      const legacyParts = [];
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.length;
        if (bytes > 2 * 1024 * 1024 * 1024) {
          await reader.cancel();
          throw Error('Study archive exceeds the decompressed size limit.');
        }
        if (mode === null)
          mode = new TextDecoder()
            .decode(chunk.value.slice(0, 160))
            .includes('urban-morphos-graph-lines-1')
            ? 'graph'
            : 'legacy';
        if (mode === 'legacy') {
          legacyParts.push(chunk.value);
          continue;
        }
        buffer += decoder.decode(chunk.value, { stream: true });
        let end;
        while ((end = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 1);
          if (!line.trim()) continue;
          const record = JSON.parse(line);
          if (!header) {
            header = record;
            if (header.format !== 'urban-morphos-graph-lines-1')
              throw Error('Unsupported study archive.');
          } else nodes.push(record);
        }
      }
      buffer += decoder.decode();
      if (mode === 'legacy') buffer = await new Blob(legacyParts).text();
      if (header) {
        if (buffer.trim()) nodes.push(JSON.parse(buffer));
        value = restoreArchiveGraph({ storageEncoding: 'graph-1', entry: header.entry, nodes });
      } else value = restoreArchiveGraph(JSON.parse(buffer));
      value = restoreSavedProject(value);
    }
    self.postMessage({ value });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
