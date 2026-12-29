import json
from pathlib import Path

DATA_DIR = Path("data")
VOCAB_PATH = DATA_DIR / "vocab.json"
EXTRA_QUIZ_PATH = DATA_DIR / "extra-quiz.json"

# Perbaikan konjugasi/Präteritum yang salah dari generasi otomatis sebelumnya
MANUAL_VERB_FIXES = {
    "abgeben": {"praeteritum": "gab ab", "perfekt": "hat abgegeben", "verbType": "unregelmäßig", "auxiliary": "haben"},
    "abschließen": {"praeteritum": "schloss ab", "perfekt": "hat abgeschlossen", "verbType": "unregelmäßig", "auxiliary": "haben"},
    "anmachen": {"praeteritum": "machte an", "perfekt": "hat angemacht", "verbType": "regelmäßig", "auxiliary": "haben"},
    "ansehen": {"praeteritum": "sah an", "perfekt": "hat angesehen", "verbType": "unregelmäßig", "auxiliary": "haben"},
    "aufmachen": {"praeteritum": "machte auf", "perfekt": "hat aufgemacht", "verbType": "regelmäßig", "auxiliary": "haben"},
    "ausgeben": {"praeteritum": "gab aus", "perfekt": "hat ausgegeben", "verbType": "unregelmäßig", "auxiliary": "haben"},
    "ausgehen": {"praeteritum": "ging aus", "perfekt": "ist ausgegangen", "verbType": "unregelmäßig", "auxiliary": "sein"},
    "ausmachen": {"praeteritum": "machte aus", "perfekt": "hat ausgemacht", "verbType": "regelmäßig", "auxiliary": "haben"},
    "aussehen": {"praeteritum": "sah aus", "perfekt": "hat ausgesehen", "verbType": "unregelmäßig", "auxiliary": "haben"},
    "aussprechen": {"praeteritum": "sprach aus", "perfekt": "hat ausgesprochen", "verbType": "unregelmäßig", "auxiliary": "haben"},
    "buchstabieren": {"praeteritum": "buchstabierte", "perfekt": "hat buchstabiert", "verbType": "regelmäßig", "auxiliary": "haben"},
}

def audit_vocab():
    if not VOCAB_PATH.exists():
        print(f"[SKIP] {VOCAB_PATH} tidak ditemukan.")
        return
    data = json.loads(VOCAB_PATH.read_text(encoding="utf-8"))
    fixed = 0
    for item in data:
        key = item.get("key") or item.get("de")
        if key in MANUAL_VERB_FIXES:
            item.update(MANUAL_VERB_FIXES[key])
            item["conjugationStatus"] = "diaudit & diperbaiki"
            fixed += 1
        # Bersihkan artefak huruf kecil di awal kalimat pada tip
        tip = item.get("tip", "")
        if "bentuk lampau sederhana:" in tip:
            item["tip"] = tip.replace("bentuk lampau sederhana:", "Präteritum:")
    VOCAB_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[OK] Audit vocab.json selesai: {len(data)} entri, {fixed} konjugasi diperbaiki.")

def ensure_extra_quiz_template():
    if not EXTRA_QUIZ_PATH.exists():
        sample = [
            {
                "kind": "grammar",
                "mode": "mcq",
                "cat": "Grammatik B1",
                "level": "B1",
                "theme": "Reisen & Verkehr",
                "questionId": "extra-001",
                "prompt": "Das Flugzeug ____ pünktlich um 14 Uhr vom Flughafen Frankfurt ____.",
                "promptId": "Pesawat lepas landas tepat waktu pukul 14.00 dari Bandara Frankfurt.",
                "answer": "fliegt ... ab",
                "options": ["fliegt ... ab", "abfliegt ... ", "flog ... an", "fliegt ... an"],
                "explainId": "Jawaban benar: 'fliegt ... ab'. 'abfliegen' adalah trennbares Verb sehingga awalan 'ab-' pindah ke akhir kalimat. 'fliegt ... an' salah karena 'anfliegen' berarti terbang menuju suatu bandara."
            }
        ]
        EXTRA_QUIZ_PATH.write_text(json.dumps(sample, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"[OK] Template {EXTRA_QUIZ_PATH} dibuat. Tambahkan 500 soal baru di sini untuk mencapai target 6.414 kuis.")

if __name__ == "__main__":
    audit_vocab()
    ensure_extra_quiz_template()