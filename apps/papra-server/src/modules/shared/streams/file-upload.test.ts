import { PassThrough } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { describe, expect, test } from 'vitest';
import {
  getFileStreamFromMultipartForm,
  isContentLengthPessimisticallyTooLarge,
} from './file-upload';

describe('file-upload', () => {
  describe('getFileStreamFromMultipartForm', () => {
    const headers = { 'content-type': 'multipart/form-data; boundary=example' };

    test('returns a multipart parse error if the body fails before a file is available', async () => {
      const error = new Error('Body read failed');
      const body = new ReadableStream<Uint8Array>({
        pull() {
          throw error;
        },
      });

      await expect(getFileStreamFromMultipartForm({ body, headers })).rejects.toMatchObject({
        code: 'document.parse_error',
        statusCode: 400,
        cause: error,
      });
    });

    test('preserves a body read error for a file consumer that attaches later', async () => {
      const error = new Error('Body read failed');
      const { promise: bodyFailure, resolve: failBody } = Promise.withResolvers<Error>();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const part = [
            '--example',
            'Content-Disposition: form-data; name="file"; filename="example.txt"',
            'Content-Type: text/plain',
            '',
            'example content',
          ].join('\r\n');
          controller.enqueue(new TextEncoder().encode(part));
        },
        async pull() {
          throw await bodyFailure;
        },
      });

      const { fileStream } = await getFileStreamFromMultipartForm({ body, headers });
      const fileClosed = new Promise<void>((resolve) => fileStream.once('close', resolve));
      failBody(error);
      await fileClosed;

      await expect(pipeline(fileStream, new PassThrough())).rejects.toBe(error);
    });
  });

  describe('isContentLengthPessimisticallyTooLarge', () => {
    test(`a file upload request is considered pessimistically too large when 
        - a content length header is present
        - a max file size limit is provided
        - the content length is greater than the max file size limit plus an over-estimated overhead due to the multipart form data (boundaries, metadata, etc)`, () => {
      expect(
        isContentLengthPessimisticallyTooLarge({
          contentLength: 1_000,
          maxFileSize: 1_000,
          overhead: 512,
        }),
      ).to.eql(false);

      expect(
        isContentLengthPessimisticallyTooLarge({
          contentLength: undefined,
          maxFileSize: 1_000,
          overhead: 512,
        }),
      ).to.eql(false);

      expect(
        isContentLengthPessimisticallyTooLarge({
          contentLength: 1_000,
          maxFileSize: undefined,
          overhead: 512,
        }),
      ).to.eql(false);

      expect(
        isContentLengthPessimisticallyTooLarge({
          contentLength: undefined,
          maxFileSize: undefined,
          overhead: 512,
        }),
      ).to.eql(false);

      expect(
        isContentLengthPessimisticallyTooLarge({
          contentLength: 1_513,
          maxFileSize: 1_000,
          overhead: 512,
        }),
      ).to.eql(true);
    });
  });
});
