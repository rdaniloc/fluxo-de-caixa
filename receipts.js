const signatures = [
  { mime: "application/pdf", bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { mime: "image/jpeg", bytes: [0xff, 0xd8, 0xff] },
  { mime: "image/png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: "image/webp", bytes: [0x52, 0x49, 0x46, 0x46], webp: true }
];

export function validReceipt(receipt) {
  return receipt && typeof receipt.id === "string" && typeof receipt.name === "string" &&
    receipt.name.trim() !== "" && receipt.blob instanceof Blob && receipt.blob.size > 0 &&
    signatures.some(({ mime }) => receipt.blob.type === mime);
}

export async function receiptFromFile(file) {
  let header;
  try {
    header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  } catch {
    throw new Error("Falha ao ler o comprovante. Selecione o arquivo novamente.");
  }
  const format = signatures.find(({ bytes, webp }) => {
    const prefix = bytes.every((byte, index) => header[index] === byte);
    return prefix && (!webp || [0x57, 0x45, 0x42, 0x50].every((byte, index) => header[index + 8] === byte));
  });
  if (!format) throw new Error("Escolha um comprovante em PDF, JPG, PNG ou WebP.");

  return {
    id: crypto.randomUUID(),
    name: file.name,
    blob: file.slice(0, file.size, format.mime)
  };
}

export function receiptPicker(mount) {
  const field = document.getElementById("receipt-picker").content.firstElementChild.cloneNode(true);
  mount.append(field);
  const input = field.querySelector("input");
  const label = field.querySelector(".receipt-label");
  const currentFile = field.querySelector(".receipt-current");
  const fileName = field.querySelector(".receipt-name");
  const message = field.querySelector(".receipt-message");
  const remove = field.querySelector("button");
  let existing = null;
  let removed = false;

  function showMessage(text) {
    message.textContent = text;
    message.hidden = !text;
  }

  function setKind(kind) {
    const description = kind === "out" ? "Comprovante de pagamento" : "Comprovante de recebimento";
    label.textContent = description;
    input.setAttribute("aria-label", description);
  }

  function showSelection() {
    const [selected] = input.files;
    const visibleFile = selected ?? (removed ? null : existing);
    currentFile.hidden = !visibleFile;
    fileName.textContent = visibleFile?.name ?? "";
    remove.textContent = selected ? "Limpar seleção" : "Remover comprovante";
  }

  input.addEventListener("change", () => {
    showMessage("");
    showSelection();
  });

  remove.addEventListener("click", () => {
    if (input.files.length) {
      input.value = "";
      showMessage("");
    } else {
      removed = true;
      showMessage("O comprovante será removido ao salvar.");
    }
    showSelection();
    input.focus();
  });

  return {
    setKind,
    reset(kind, receipt = null) {
      existing = receipt;
      removed = false;
      input.value = "";
      showSelection();
      showMessage("");
      setKind(kind);
    },
    async value() {
      const [file] = input.files;
      if (!file) return removed ? null : existing;
      try {
        return await receiptFromFile(file);
      } catch (error) {
        showMessage(error instanceof Error ? error.message : "Falha ao ler o arquivo.");
        input.focus();
        return undefined;
      }
    }
  };
}
