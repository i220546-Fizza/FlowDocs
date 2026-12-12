import { filePart } from './upload';

jest.mock('../../lib/api', () => ({ api: {} }));
jest.mock('expo-file-system', () => ({
  File: class {
    async bytes() {
      return new TextEncoder().encode('%PDF-test');
    }
  },
}));

// The converter Expo's fetch runs on every upload from the phone.
const { convertFormDataAsync } = require('expo/src/winter/fetch/convertFormData');

test('a picked file becomes a multipart part that Expo can send', async () => {
  const part = filePart({ uri: 'file:///x', name: 'May bill.pdf', type: 'application/pdf' });
  const form = { entries: () => [['file', part]] };
  const { body } = await convertFormDataAsync(form, 'BOUNDARY');
  const sent = new TextDecoder().decode(body);
  expect(sent).toContain('name="file"; filename="May-bill.pdf"');
  expect(sent).toContain('content-type: application/pdf');
  expect(sent).toContain('%PDF-test');
});
