// Adding an image file from the editor: the file goes to the local panel, which checks it, names it by the record
// and the start of its hash and puts it into public/avatars/ or public/covers/; its path lands in the field.
for (const input of document.querySelectorAll("[data-image-upload]")) {
  const target = document.getElementById(input.dataset.uploadTarget);
  const status = input.closest("[data-upload]")?.querySelector("[data-upload-status]");
  if (!target || !status) continue;
  const form = input.closest("form");
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    status.dataset.tone = "";
    status.textContent = "Завантаження…";
    try {
      // The file is named by the record: its slug, or its name while the record is new.
      const name = input.dataset.uploadName || form?.querySelector(input.dataset.uploadNameFrom || "#name")?.value || "";
      const response = await fetch(`/admin/upload-image?${new URLSearchParams({kind: input.dataset.imageUpload, name})}`, {
        method: "POST", body: file,
        headers: {"content-type": "application/octet-stream", "x-panel-token": form?.querySelector('input[name="token"]')?.value ?? ""},
      });
      const answer = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(answer.error || `Не вдалося завантажити (HTTP ${response.status}).`);
      target.value = answer.path;
      target.dispatchEvent(new Event("input", {bubbles: true}));
      status.dataset.tone = "ok";
      status.textContent = `Збережено як ${answer.path}${answer.existed ? " (такий файл уже був)" : ""}. Збережи правку; перед злиттям у main — npm run covers:upload.`;
    } catch (error) {
      status.dataset.tone = "error";
      status.textContent = error.message;
    } finally {
      input.value = "";
    }
  });
}
