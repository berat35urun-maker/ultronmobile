"""Gerçek .pte dosyasını masaüstünde çalıştıran küçük sunucu (stdin JSON satırı -> stdout ikili yanıt).
Gereksinim: pip install executorch "tokenizers<1" pytorch_tokenizers. Uygulamanın parçası değildir."""
import json, os, struct, sys

out = os.fdopen(os.dup(1), "wb", buffering=0)
os.dup2(2, 1)  # kütüphane çıktıları protokolü bozmasın

import torch
import executorch.extension.llm.custom_ops.custom_ops  # noqa: F401
import executorch.kernels.quantized  # noqa: F401
from executorch.runtime import Runtime
from tokenizers import Tokenizer

model_path, tokenizer_path = sys.argv[1:3]
tokenizer = Tokenizer.from_file(tokenizer_path)
program = Runtime.get().load_program(model_path)
forward = program.load_method("forward")
max_seq = program.load_method("get_max_seq_len").execute([])[0]
pos = 0


def send(payload: bytes):
    out.write(struct.pack("<I", len(payload)) + payload)


send(b"ready")
for line in sys.stdin:
    req = json.loads(line)
    if req["op"] == "decode":
        send(tokenizer.decode(req["ids"], skip_special_tokens=False).encode())
        continue
    if req["op"] == "count":
        send(str(len(tokenizer.encode(req["text"], add_special_tokens=False).ids)).encode())
        continue
    if req["op"] == "prompt":
        pos = 0
        ids = tokenizer.encode(req["text"], add_special_tokens=False).ids
    else:
        ids = req["ids"]
    logits = None
    for i in range(0, len(ids), max_seq):
        chunk = ids[i : i + max_seq]
        logits = forward.execute([torch.tensor([chunk]), torch.tensor([pos])])[0]
        pos += len(chunk)
    send(logits.contiguous().numpy().astype("float32").tobytes())
