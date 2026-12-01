# Sevak Quick Guide (Hinglish): swap the screenshots for the current (Lekha) app screens. Text stays as it is.
# Run after build_guides.py (which writes sevak-quick-hinglish-guide.html with the old screens):
#   python hinglish_sevak_screens.py
# Updates the HTML, "vSeva Sevak Quick Guide (Hinglish).pdf" and its website copy.
import pathlib, shutil, subprocess

here = pathlib.Path(__file__).resolve().parent
html_path = here / 'sevak-quick-hinglish-guide.html'
doc = html_path.read_text(encoding='utf-8')

SWAP = {
    'assets/screens/01-login.jpg': 'assets/screens-lekha/01-login.jpg',
    'assets/screens/43-profile-ring.jpg': 'assets/screens-lekha/43-profile-ring.jpg',
    'assets/screens/30-entry-step1.jpg': 'assets/screens-lekha/30-entry-step1.jpg',
    'assets/screens/33-entry-step2-filled.jpg': 'assets/screens-lekha/33-entry-step2-filled.jpg',
    'assets/screens/35-entry-step3-selected.jpg': 'assets/screens-lekha/35-entry-step3-selected.jpg',
    'assets/screens/36-entry-step4.jpg': 'assets/screens-lekha/36-entry-step4.jpg',
    'assets/screens/64-my-vihars.jpg': 'assets/screens-lekha/64-my-vihars.jpg',
    'assets/screens/69-sevak-contacts.jpg': 'assets/screens-lekha/69-sevak-contacts.jpg',
    'assets/screens/share-sheet-new.png': 'assets/screens-lekha/52-share.jpg',
    'assets/sankalp-popup.png': 'assets/screens-lekha/sankalp-popup.png',
    'assets/share-badge.png': 'assets/screens-lekha/share-badge.png',
}
for a, b in SWAP.items():
    doc = doc.replace(a, b)
assert 'assets/screens/' not in doc, 'an old screen is still in the guide'
# the new screens carry their own status bar (402 x 874, exactly the frame's screen), so no white band on top
CSS = '.droid img { padding-top: 0; background: #F2EEE7; }\n'
if CSS not in doc:
    doc = doc.replace('</style>', CSS + '</style>', 1)
html_path.write_text(doc, encoding='utf-8')

pdf_path = here / 'vSeva Sevak Quick Guide (Hinglish).pdf'
subprocess.run([r'C:\Program Files\Google\Chrome\Application\chrome.exe', '--headless=new', '--disable-gpu',
                '--no-pdf-header-footer', '--virtual-time-budget=15000', f'--print-to-pdf={pdf_path}',
                html_path.as_uri()], check=True, capture_output=True)
shutil.copyfile(pdf_path, here.parent.parent / 'public' / 'vseva-site' / 'vSeva-Sevak-Guide-Hinglish.pdf')
print('ok ->', pdf_path.name, '+ public/vseva-site/vSeva-Sevak-Guide-Hinglish.pdf')
