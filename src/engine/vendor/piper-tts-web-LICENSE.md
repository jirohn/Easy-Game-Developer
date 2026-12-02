piper_phonemize.mjs: cargador JS (emscripten) de @jtsage/piper-tts-web 1.2.0 (fork de @mintplex-labs/piper-tts-web y @diffusionstudio/vits-web), licencia MIT.
Piper (rhasspy/piper): MIT. El módulo de fonemas (piper_phonemize.wasm/.data, con eSpeak NG, GPL-3.0) NO se incluye en EGD:
se descarga la primera vez que se usa la voz IA desde cdn.jsdelivr.net (@diffusionstudio/piper-wasm 1.0.0).
Las voces se descargan desde huggingface.co/rhasspy/piper-voices; cada voz tiene su propia licencia (ver su MODEL_CARD).
