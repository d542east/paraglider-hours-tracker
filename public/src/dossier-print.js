const btn = document.getElementById('btn-print-dossier');
if (btn) {
  btn.addEventListener('click', () => window.print());
}
