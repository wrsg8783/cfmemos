import { json, error } from './utils.js';

// Proxy image upload to https://admin.oopss.top/upload
// Client sends multipart/form-data here; we forward it to the remote service
// and return its JSON response (containing the resulting image URL).
export async function uploadImage(request, env) {
  if (!env.UPLOAD_URL) return error('上传服务未配置。', 500);
  const formData = await request.formData();

  // Forward to remote with the same multipart payload
  const remote = await fetch(env.UPLOAD_URL, {
    method: 'POST',
    body: formData, // re-serializes as multipart/form-data with boundary
  });

  const text = await remote.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { success: false, result: [], raw: text };
  }

  return json(data, remote.status);
}
