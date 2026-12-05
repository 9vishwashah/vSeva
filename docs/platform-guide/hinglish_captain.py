# Hinglish Captain Guide: "vSeva Captain Guide (Hinglish).pdf"
# Takes the English captain-guide.html (made by build_guides.py), swaps every text for its Hinglish version
# and the screenshots for the current (Lekha) app screens, then prints the PDF with Chrome.
# Names of app screens and buttons (spans with class "ui", "My Vihars", "Submit Entry" ...) stay in English
# because the screenshots show the English app.
#   python hinglish_captain.py            (run build_guides.py first if the English guide changed)
import pathlib, re, shutil, subprocess, sys

here = pathlib.Path(__file__).resolve().parent
root = here.parent.parent
doc = (here / 'captain-guide.html').read_text(encoding='utf-8')

# ---------------------------------------------------------------- screenshots: current app (Lekha) screens
SRC = root / 'scripts' / 'site-sources' / 'app-screens'
LEKHA = here / 'assets' / 'screens-lekha'
SCREENS = ['02-register', '05-directory', '10-dashboard', '21-group-analytics', '23-add-sevaks', '24-vchat',
           '30-entry-step1', '33-entry-step2-filled', '35-entry-step3-selected', '36-entry-step4',
           '40-profile', '42-idcard', '50-alert-vihar', '51-export', '52-share', '69-sevak-contacts']
missing = [s for s in SCREENS if not (LEKHA / f'{s}.jpg').exists()]
if missing:  # 40-profile (Captain) and 42-idcard are not on the website, they live only in screens-lekha
    from PIL import Image
    LEKHA.mkdir(exist_ok=True)
    for s in missing:
        src = SRC / f'{s}.jpg'
        if not src.exists():
            sys.exit(f'missing screen: {s} (put a 804x1748 capture in {LEKHA})')
        im = Image.open(src).convert('RGB')
        im.resize((760, round(im.height * 760 / im.width)), Image.LANCZOS).save(LEKHA / f'{s}.jpg', quality=84, optimize=True)
for s in SCREENS:
    doc = doc.replace(f'assets/screens/{s}.jpg', f'assets/screens-lekha/{s}.jpg')
# the new screens carry their own status bar (402 x 874, exactly the frame's screen), so no white band on top
doc = doc.replace('</style>', '.droid img { padding-top: 0; background: #F2EEE7; }\n</style>', 1)

# ---------------------------------------------------------------- text
T = [
    ('<title>vSeva Captain Guide</title>', '<title>vSeva Captain Guide (Hinglish)</title>'),
    # cover
    ('VSEVA · CAPTAIN GUIDE</p>', 'VSEVA · CAPTAIN GUIDE · HINGLISH</p>'),
    ('FOR CAPTAINS &amp; VICE CAPTAINS', 'CAPTAINS AUR VICE CAPTAINS KE LIYE'),
    ('Manage Your<br>Vihar Sevak<br>Records<span', 'Apne Vihar<br>Sevakon ka<br>Record Rakhein<span'),
    ("Record every Vihar, look after your Sevaks and follow your group's Sankalp, from your phone.",
     'Har Vihar record karein, apne Sevakon ka dhyaan rakhein aur group ka Sankalp follow karein, apne phone se.'),
    # welcome
    ('<div class="run"><span>Welcome</span>', '<div class="run"><span>Swagat</span>'),
    ('One record of<em>every Vihar.</em>', 'Har Vihar ka<em>ek record.</em>'),
    ('vSeva is an app for Jain Vihar Seva groups. Sevaks record each Vihar in a minute; the Captain sees the whole group: who served, which routes, how many kilometres, and how the year is going.',
     'vSeva Jain Vihar Seva groups ke liye ek app hai. Sevak har Vihar ek minute mein record karte hain; Captain poora group dekhte hain: kisne Seva ki, kaun-se routes, kitne kilometre, aur saal kaisa chal raha hai.'),
    ('Names and phone numbers in every screenshot are anonymised.', 'Har screenshot mein naam aur phone number badle gaye hain.'),
    # install
    ('<div class="run"><span>Start here</span>', '<div class="run"><span>Yahan se shuru</span>'),
    ('Install the<em>vSeva app.</em>', 'vSeva app<em>install karein.</em>'),
    ('Start with the vSeva app from the <b>Google Play Store</b>.', 'Shuruaat <b>Google Play Store</b> se vSeva app install karke karein.'),
    ('Scan the QR to open it', 'Kholne ke liye QR scan karein'),
    ('<h3>Open Play Store</h3>', '<h3>Play Store kholein</h3>'),
    ('On your Android phone, open <b>Google Play Store</b>.', 'Apne Android phone mein <b>Google Play Store</b> kholein.'),
    ('<h3>Search “vSeva”</h3>', '<h3>“vSeva” search karein</h3>'),
    ('Or scan the QR. Look for <b>vSeva – Vihar Seva Management</b>.', 'Ya QR scan karein. <b>vSeva – Vihar Seva Management</b> chunein.'),
    ('<h3>Install, then Open</h3>', '<h3>Install, phir Open</h3>'),
    ('Tap <span class="ui">Install</span>, then <span class="ui">Open</span>. Allow notifications.',
     '<span class="ui">Install</span> dabayein, phir <span class="ui">Open</span>. Notifications ki permission dein.'),
    ("Tap <span class=\"ui\">Create Captain Account</span> and send your group's details (next pages).",
     '<span class="ui">Create Captain Account</span> dabayein aur apne group ki details bhejein (agle pages dekhein).'),
    ('<b>vSeva</b> on Google Play', 'Google Play par <b>vSeva</b>'),
    ('On an iPhone? Use Safari', 'iPhone hai? Safari use karein'),
    ('Open <b>vseva.vjas.in</b> in <b>Safari</b>', '<b>Safari</b> mein <b>vseva.vjas.in</b> kholein'),
    ('Tap <b>Share</b> (square with arrow ↑)', '<b>Share</b> dabayein (teer ↑ wala square)'),
    ('Tap <b>Add to Home Screen</b>, then <b>Add</b>', '<b>Add to Home Screen</b> dabayein, phir <b>Add</b>'),
    ('Open <b>vSeva</b> from your Home Screen', 'Home Screen se <b>vSeva</b> kholein'),
    ('<b>Notifications on:</b> they bring Upcoming Vihar alerts, approvals, reminders and birthday wishes.',
     '<b>Notifications on rakhein:</b> inse Upcoming Vihar alerts, approvals, reminders aur birthday wishes milte hain.'),
    # what vSeva does
    ('<div class="run"><span>The platform</span>', '<div class="run"><span>Platform</span>'),
    ('What vSeva<em>does.</em>', 'vSeva kya<em>karta hai.</em>'),
    ('<h3>Record Vihars</h3>', '<h3>Vihar record karein</h3>'),
    ("A four-step form. Distance comes from your group's routes.", 'Chaar steps ka form. Distance aapke group ke routes se apne aap aati hai.'),
    ("Sevaks' Vihars wait for the Captain to approve them.", 'Sevakon ke Vihar Captain ke approval ka intezaar karte hain.'),
    ('<h3>Stats and Sankalp</h3>', '<h3>Stats aur Sankalp</h3>'),
    ('Kilometres, streaks, rank, leaderboards and a yearly target.', 'Kilometre, streaks, rank, leaderboards aur saal ka target.'),
    ('<h3>Members and routes</h3>', '<h3>Members aur routes</h3>'),
    ('The Captain creates logins and keeps the route list.', 'Captain logins banate hain aur routes ki list rakhte hain.'),
    ('Upcoming Vihar alerts, group chat, Call and WhatsApp.', 'Upcoming Vihar alerts, group chat, Call aur WhatsApp.'),
    ('<h3>Reports and sharing</h3>', '<h3>Reports aur sharing</h3>'),
    ('PDF / Excel exports, Seva cards and a Vihar Seva ID card.', 'PDF / Excel exports, Seva cards aur Vihar Seva ID card.'),
    ('<h3>Directory and Derasars</h3>', '<h3>Directory aur Derasar</h3>'),
    ('A public directory and a finder for Derasars near you.', 'Public directory, aur aapke paas ke Derasar dhoondhne ki suvidha.'),
    ('In English, ગુજરાતી and हिंदी: tap EN at the top of any screen.', 'English, ગુજરાતી aur हिंदी mein: kisi bhi screen ke upar EN dabayein.'),
    # roles
    ('Captain<em>and Sevak.</em>', 'Captain<em>aur Sevak.</em>'),
    ('Each group has <b>one Captain account</b> and any number of <b>Sevak accounts</b>. The <b>Captain and Vice Captain share the same Captain account</b> and sign in with the same username and password.',
     'Har group mein <b>ek Captain account</b> aur kitne bhi <b>Sevak accounts</b> hote hain. <b>Captain aur Vice Captain ek hi Captain account use karte hain</b> aur same username aur password se sign in karte hain.'),
    ('>One Captain account · Captain + Vice Captain<', '>Ek Captain account · Captain + Vice Captain<'),
    ('<b>Captain and Vice Captain walk Vihars too:</b> each should also create their <b>own Sevak account</b> (More → Add Sevaks), so their Vihars count in their own stats and Sankalp.',
     '<b>Captain aur Vice Captain bhi Vihar karte hain:</b> dono apna <b>alag Sevak account</b> bhi banayein (More → Add Sevaks), taaki unke Vihar unke apne stats aur Sankalp mein judein.'),
    ('<th>Action</th><th>Captain</th><th>Sevak</th>', '<th>Kaam</th><th>Captain</th><th>Sevak</th>'),
    ('<td>Record a Vihar</td><td>Counts at once</td><td>After approval</td>', '<td>Vihar record karna</td><td>Turant judta hai</td><td>Approval ke baad</td>'),
    ('<td>Approve entries</td>', '<td>Entries approve karna</td>'),
    ('<td>Edit / delete entries</td>', '<td>Entries edit / delete karna</td>'),
    ('<td>Yes</td>', '<td>Haan</td>'),
    ('<td>No</td>', '<td>Nahi</td>'),
    ('<td>Whole group</td><td>Own + group analytics</td>', '<td>Poora group</td><td>Apne + group analytics</td>'),
    ('<td>Manages</td><td>Views contacts</td>', '<td>Manage karte hain</td><td>Contacts dekhte hain</td>'),
    ('<td>Sends</td><td>Receives</td>', '<td>Bhejte hain</td><td>Paate hain</td>'),
    ('<td>Group; can lock</td><td>Own</td>', '<td>Group ka; lock kar sakte hain</td><td>Apna</td>'),
    ('<td>Post in VChat</td><td>Always</td><td>If allowed</td>', '<td>VChat mein post</td><td>Hamesha</td><td>Permission ho to</td>'),
    ('<td>Export reports</td>', '<td>Reports export karna</td>'),
    # setup
    ('<div class="run"><span>Getting started</span>', '<div class="run"><span>Shuruaat</span>'),
    ('Bring your<em>group on.</em>', 'Apne group ko<em>jodein.</em>'),
    ('A group starts with its Captain. The vSeva team reviews every new group.', 'Group ki shuruaat Captain se hoti hai. vSeva team har naye group ko review karti hai.'),
    ('<h3>Apply in the app</h3>', '<h3>App mein apply karein</h3>'),
    ('Open vSeva and, on the sign-in screen, tap <span class="ui">Create Captain Account</span> and fill in the Captain, group and address details.',
     'vSeva kholein, sign-in screen par <span class="ui">Create Captain Account</span> dabayein aur Captain, group aur address ki details bharein.'),
    ('<h3>Wait for review</h3>', '<h3>Review ka intezaar karein</h3>'),
    ('Once approved, the Captain signs in with their <b>email</b> as username and <b>mobile number</b> as password.',
     'Approve hone ke baad Captain apne <b>email</b> ko username aur <b>mobile number</b> ko password rakhkar sign in karte hain.'),
    ('<h3>Check group details</h3>', '<h3>Group details check karein</h3>'),
    ('Tap your photo → <span class="ui">Profile &amp; Settings</span> → confirm names and city → <span class="ui">Save Changes</span>.',
     'Upar right mein apni photo dabayein → <span class="ui">Profile &amp; Settings</span> → naam aur city check karein → <span class="ui">Save Changes</span>.'),
    ('<h3>Set the Group Sankalp</h3>', '<h3>Group Sankalp set karein</h3>'),
    ('In Profile &amp; Settings, <span class="ui">Edit</span> Group Sankalp: Vihars the group aims for this year.',
     'Profile &amp; Settings mein Group Sankalp par <span class="ui">Edit</span> dabayein: is saal group kitne Vihar karna chahta hai.'),
    ('<h3>Add routes</h3>', '<h3>Routes add karein</h3>'),
    ('<span class="ui">More → Manage Routes</span>: From, To, km and an optional Via.', '<span class="ui">More → Manage Routes</span>: From, To, km aur chahein to Via.'),
    ('<h3>Add Sevaks</h3>', '<h3>Sevaks add karein</h3>'),
    ('<span class="ui">More → Add Sevaks</span>: name, mobile, gender. Add yourself and the Vice Captain too. Share the login on WhatsApp in one tap; they install vSeva from Google Play.',
     '<span class="ui">More → Add Sevaks</span>: naam, mobile, gender. Khud ko aur Vice Captain ko bhi add karein. Login ek tap mein WhatsApp par share karein; Sevak Google Play se vSeva install karte hain.'),
    ('<h3>Add emergency contacts</h3>', '<h3>Emergency contacts add karein</h3>'),
    ('<span class="ui">More → Contacts</span>. Every Sevak sees them.', '<span class="ui">More → Contacts</span>. Har Sevak inhe dekh sakta hai.'),
    # the first two screens
    ('The first<em>two screens.</em>', 'Pehli<em>do screens.</em>'),
    ('<b>Create Captain Account</b><br>reviewed by the vSeva team', '<b>Create Captain Account</b><br>vSeva team review karti hai'),
    ('<b>More → Add Sevaks</b><br>mobile number = first password', '<b>More → Add Sevaks</b><br>mobile number = pehla password'),
    ('☐ Captain approved', '☐ Captain approve hua'),
    ('☐ Group details saved', '☐ Group details save ki'),
    ('☐ Group Sankalp set', '☐ Group Sankalp set kiya'),
    ('☐ Routes added', '☐ Routes add kiye'),
    ('☐ Sevaks added', '☐ Sevaks add kiye'),
    ('☐ Contacts added', '☐ Contacts add kiye'),
    # captain guide
    ('Running<em>the group.</em>', 'Group<em>chalana.</em>'),
    ('Bottom bar: <span class="ui">Statistics</span>, <span class="ui">View Entries</span>, <span class="ui">New Entry</span>, <span class="ui">More</span> and your photo.',
     'Neeche ki bar: <span class="ui">Statistics</span>, <span class="ui">View Entries</span>, <span class="ui">New Entry</span> aur <span class="ui">More</span>. Aapki photo upar right mein hai.'),
    ("<b>Statistics</b>, the Captain's home", '<b>Statistics</b>, Captain ki home screen'),
    ('<th>To…</th><th>Go to</th>', '<th>Kya karna hai</th><th>Kahan jayein</th>'),
    ('<tr><td>Approve</td>', '<tr><td>Approve karna</td>'),
    ('<tr><td>Record</td>', '<tr><td>Vihar record karna</td>'),
    ('<tr><td>Edit / delete</td>', '<tr><td>Edit / delete karna</td>'),
    ('<tr><td>Alert a Vihar</td>', '<tr><td>Vihar ka alert</td>'),
    ('Only the Captain can approve, edit, delete, export, add Sevaks and manage routes and contacts.',
     'Sirf Captain hi approve, edit, delete, export, Sevaks add aur routes va contacts manage kar sakte hain.'),
    # approvals
    ("Approve your<em>Sevaks' Vihars.</em>", 'Sevakon ke Vihar<em>approve karein.</em>'),
    ("A Vihar submitted by a Sevak waits for you. It counts in the group's numbers only after you approve it.",
     'Sevak ka submit kiya Vihar aapka intezaar karta hai. Aapke approve karne ke baad hi woh group ke numbers mein judta hai.'),
    ('>Sevak submits<', '>Sevak submit<'),
    ('>waiting for you<', '>aapke paas<'),
    ('>counts everywhere<', '>har jagah judta<'),
    ('>Sevak is notified<', '>Sevak ko notification<'),
    ('<h3>Open Pending Approvals</h3>', '<h3>Pending Approvals kholein</h3>'),
    ('<span class="ui">More → Pending Approvals</span>. You are also notified when one arrives.',
     '<span class="ui">More → Pending Approvals</span>. Nayi entry aane par aapko notification bhi milta hai.'),
    ('<h3>Check the entry</h3>', '<h3>Entry check karein</h3>'),
    ('Route, date, Sadhu / Sadhvi and the Sevaks on it.', 'Route, date, Sadhu / Sadhvi aur us Vihar ke Sevak.'),
    ('<h3>Decide</h3>', '<h3>Faisla karein</h3>'),
    ('<span class="ui">Approve</span>, <span class="ui">Edit Entry</span> to correct it, or <span class="ui">Reject</span>. A rejection notifies the Sevak who submitted it.',
     '<span class="ui">Approve</span> karein, sudhaarne ke liye <span class="ui">Edit Entry</span>, ya <span class="ui">Reject</span>. Reject karne par submit karne wale Sevak ko notification jaata hai.'),
    ('<b>Your own entries</b> (New Entry) count straight away; they need no approval.',
     '<b>Aapki apni entries</b> (New Entry) turant judti hain; unhe approval ki zaroorat nahi.'),
    # record a Vihar
    ('<div class="run"><span>Record a Vihar</span>', '<div class="run"><span>Vihar record karein</span>'),
    ('Record a Vihar<em>steps 1–2</em>', 'Vihar record karein<em>steps 1–2</em>'),
    ('Record a Vihar<em>steps 3–4</em>', 'Vihar record karein<em>steps 3–4</em>'),
    ('Sevaks: <span class="ui">Add Vihar</span> on Home. Captain: <span class="ui">New Entry</span>. The same form for both.',
     'Sevak: Home par <span class="ui">Add Vihar</span>. Captain: <span class="ui">New Entry</span>. Dono ke liye ek hi form.'),
    ('<b>Date</b> (today by default) and <b>Vihar Session</b>: Morning or Evening.', '<b>Date</b> (default aaj ki) aur <b>Vihar Session</b>: Morning ya Evening.'),
    ('Tap <b>Sadhubhagwan</b> and/or <b>Sadhvijibhagwan</b> and enter how many. Pick <b>From</b> and <b>To</b>; the distance appears.',
     '<b>Sadhubhagwan</b> aur/ya <b>Sadhvijibhagwan</b> dabayein aur sankhya likhein. <b>From</b> aur <b>To</b> chunein; distance apne aap aa jaati hai.'),
    ('Add <b>every Sevak</b> who walked (at least one). Answer <b>Wheelchair</b> and <b>Car Seva (Updhi)</b>; if Yes, choose who.',
     'Saath chalne wale <b>har Sevak</b> ko add karein (kam se kam ek). <b>Wheelchair</b> aur <b>Car Seva (Updhi)</b> ka jawab dein; Yes ho to kisne ki, woh chunein.'),
    ('Optional <b>Samuday</b> and <b>Notes</b>, then <span class="ui">Submit Entry</span>.', '<b>Samuday</b> aur <b>Notes</b> (optional), phir <span class="ui">Submit Entry</span>.'),
    ('<b>One Sevak submits each Vihar</b> for everyone on it. Others should not submit it again.',
     '<b>Har Vihar sirf ek Sevak submit kare</b>, sabke liye. Baaki log use dobara submit na karein.'),
    # statistics
    ('Reading your<em>numbers.</em>', 'Apne numbers<em>samjhein.</em>'),
    ('Counted from approved Vihars in the selected Vihar Year. Change the year with the <span class="ui">VY</span> menu.',
     'Chune gaye Vihar Year ke approved Vihar se gine jaate hain. Saal badalne ke liye <span class="ui">VY</span> menu use karein.'),
    ('<td>Kilometres walked</td>', '<td>Kitne kilometre chale</td>'),
    ('<td>Number of Vihars</td>', '<td>Kitne Vihar kiye</td>'),
    ('<td>Bhagwant served</td>', '<td>Kitne Bhagwant ki Seva ki</td>'),
    ('<td>Who you walk with most</td>', '<td>Sabse zyada kiske saath chale</td>'),
    ('<td>By Vihars, then km</td>', '<td>Pehle Vihar, phir km se</td>'),
    ('<td>Days in a row</td>', '<td>Lagataar kitne din</td>'),
    ('<td>Did a Vihar this year</td>', '<td>Is saal Vihar kiya</td>'),
    ('<td>This week, day by day</td>', '<td>Is hafte, din-ba-din</td>'),
    ('<span class="ui">More → Group Analytics</span>: totals, longest Vihar, Top Sevaks and Sevikas, last 7 days and a monthly calendar.',
     '<span class="ui">More → Group Analytics</span>: totals, sabse lamba Vihar, Top Sevaks aur Sevikas, pichhle 7 din aur mahine ka calendar.'),
    # sankalp
    ('Your year,<em>your Sankalp.</em>', 'Aapka saal,<em>aapka Sankalp.</em>'),
    ('A <b>Vihar Year</b> runs <b>14 October – 13 July</b>. The months between are Chaturmas.',
     'Ek <b>Vihar Year</b> <b>14 October se 13 July</b> tak chalta hai. Beech ke mahine Chaturmas hote hain.'),
    ('Your Vihar target for the year. It starts at <b>5</b>. Change it in <span class="ui">Profile → My Sankalp → Edit</span>. The ring on Home shows progress, like <b>1/5 · 20% complete</b>.',
     'Saal ka aapka Vihar target. Shuruaat <b>5</b> se hoti hai. Badalne ke liye <span class="ui">Profile → My Sankalp → Edit</span>. Home par ring progress dikhati hai, jaise <b>1/5 · 20% complete</b>.'),
    ("Set by the Captain for the whole group. The Captain can turn off <span class=\"ui\">Allow Sevaks to edit their Sankalp</span> to lock everyone's target.",
     'Captain poore group ke liye set karte hain. Sabka target lock karne ke liye Captain <span class="ui">Allow Sevaks to edit their Sankalp</span> band kar sakte hain.'),
    # captain tools
    ('Plan and<em>look after.</em>', 'Plan karein,<em>dhyaan rakhein.</em>'),
    ("Date, time, route, Sadhu/Sadhvi, wheelchair, car seva, police security and an emergency contact. Everyone is notified; Sevaks tap <b>I'm Interested</b>.",
     "Date, time, route, Sadhu/Sadhvi, wheelchair, car seva, police security aur emergency contact. Sabko notification jaata hai; Sevak <b>I'm Interested</b> dabate hain."),
    ('Date range, report type and columns → <b>PDF</b> or <b>Excel</b>.', 'Date range, report type aur columns chunein → <b>PDF</b> ya <b>Excel</b>.'),
    ('<span class="ui">Manage Routes</span> keeps distances. <span class="ui">Incidents</span> shows reports Sevaks sent, with photos or video.',
     '<span class="ui">Manage Routes</span> mein distances rehti hain. <span class="ui">Incidents</span> mein Sevakon ki bheji reports, photos ya video ke saath, dikhti hain.'),
    # contact
    ('<div class="run"><span>Seamless Contact</span>', '<div class="run"><span>Aasaan Sampark</span>'),
    ('Seamless<em>Contact.</em>', 'Aasaan<em>Sampark.</em>'),
    ('Added by the Captain, shown to every Sevak.', 'Captain add karte hain, har Sevak ko dikhte hain.'),
    ('Search a name, then tap <b>Call</b> or <b>WhatsApp</b>.', 'Naam search karein, phir <b>Call</b> ya <b>WhatsApp</b> dabayein.'),
    ('The bell shows alerts. Tap one to open the right screen.', 'Bell mein alerts dikhte hain. Alert dabane par sahi screen khulti hai.'),
    ('<h3>You are notified when</h3>', '<h3>Aapko notification milta hai jab</h3>'),
    ('<li>an upcoming Vihar is announced</li>', '<li>koi upcoming Vihar announce ho</li>'),
    ('<li>your Captain records a Vihar with you in it</li>', '<li>Captain aisa Vihar record karein jisme aap hon</li>'),
    ('<li>a submission is not approved, or one awaits the Captain</li>', '<li>koi entry approve na ho, ya koi entry Captain ke approval ka intezaar kar rahi ho</li>'),
    ('<li>there is a new VChat message</li>', '<li>VChat mein naya message aaye</li>'),
    ('<li>you have had no Vihar for several days</li>', '<li>kai dino se aapka koi Vihar na hua ho</li>'),
    ('<b>Phone alerts:</b> Profile → Push Notifications, and allow notifications for vSeva in your phone settings.',
     '<b>Phone alerts:</b> Profile → Push Notifications, aur phone settings mein vSeva ke notifications allow karein.'),
    # records & sharing
    ('Your Seva,<em>worth sharing.</em>', 'Aapki Seva,<em>share karne layak.</em>'),
    ('<b>Vihar Seva ID Card</b> (QR blurred)', '<b>Vihar Seva ID Card</b> (QR blur kiya hai)'),
    ('<h3>Past Vihars</h3>', '<h3>Pichhle Vihar</h3>'),
    ('<span class="ui">My Vihars</span> or <span class="ui">View Entries</span>. Each card has <b>Save</b> and <b>WhatsApp</b>.',
     '<span class="ui">My Vihars</span> ya <span class="ui">View Entries</span>. Har card par <b>Save</b> aur <b>WhatsApp</b> hai.'),
    ('The share button by Your Stats: pick a card, Story or Square, then save or share to WhatsApp or Instagram.',
     'Your Stats ke paas share button: card chunein, Story ya Square, phir save karein ya WhatsApp / Instagram par share karein.'),
    ('Profile → <b>Vihar Seva ID Card</b>. Its QR opens your verification page with emergency details.',
     'Profile → <b>Vihar Seva ID Card</b>. Iska QR aapka verification page kholta hai, emergency details ke saath.'),
    # community
    ('Beyond your<em>own group.</em>', 'Apne group se<em>aage.</em>'),
    ("Your group's chat. The Captain can follow other groups so members can read their updates. Messages stay 30 days.",
     'Aapke group ki chat. Captain doosre groups ko follow kar sakte hain taaki members unke updates padh sakein. Messages 30 din tak rehte hain.'),
    ('A public list of groups, temples and Upashrays; anyone can add a listing (reviewed first). <b>Find Derasar</b> lists temples near you, up to 100 km.',
     'Groups, Derasar aur Upashray ki public list; koi bhi listing add kar sakta hai (pehle review hoti hai). <b>Find Derasar</b> aapke paas, 100 km tak ke Derasar dikhata hai.'),
    # FAQ
    ("<div class=\"run\"><span>FAQ's</span>", '<div class="run"><span>Sawaal &amp; Jawaab</span>'),
    ("<h1>FAQ's</h1>", '<h1>Sawaal<em>&amp; Jawaab.</em></h1>'),
    ("<h3>I can't sign in.</h3>", '<h3>Sign in nahi ho raha.</h3>'),
    ('Use the username from your Captain and your mobile number. Still stuck? Tap <b>Forgot Password?</b>',
     'Captain ka diya username aur apna mobile number use karein. Phir bhi nahi ho raha? <b>Forgot Password?</b> dabayein.'),
    ('Sign in again. Nothing you saved is lost.', 'Dobara sign in karein. Save kiya hua kuch bhi nahi jaata.'),
    ("<h3>My Vihar isn't in my stats.</h3>", '<h3>Mera Vihar stats mein nahi dikh raha.</h3>'),
    ("It's probably pending. Check My Vihars, and remind your Captain.", 'Shayad pending hai. My Vihars check karein aur Captain ko yaad dilayein.'),
    ('<h3>A route is missing.</h3>', '<h3>Koi route list mein nahi hai.</h3>'),
    ('Ask your Captain to add it in Manage Routes.', 'Captain se Manage Routes mein add karwayein.'),
    ('<h3>My numbers changed.</h3>', '<h3>Mere numbers badal gaye.</h3>'),
    ('Check the Vihar Year in the VY menu.', 'VY menu mein Vihar Year check karein.'),
    ('<h3>Save or Export does nothing.</h3>', '<h3>Save ya Export se kuch nahi hota.</h3>'),
    ('Pick where to send the file in the share sheet that opens.', 'Jo share sheet khulti hai, usme chunein ki file kahan bhejni hai.'),
    ('<h3>No notifications.</h3>', '<h3>Notifications nahi aa rahe.</h3>'),
    ('Profile → Push Notifications → Enable, and allow vSeva in phone settings.', 'Profile → Push Notifications → Enable, aur phone settings mein vSeva ko allow karein.'),
    ('<h3>Using an iPhone?</h3>', '<h3>iPhone use karte hain?</h3>'),
    ('Open vseva.vjas.in in <b>Safari</b> → Share → Add to Home Screen.', '<b>Safari</b> mein vseva.vjas.in kholein → Share → Add to Home Screen.'),
    # support
    ('Your Seva journey,<em>better organized.</em>', 'Aapki Seva yatra,<em>aur vyavasthit.</em>'),
    ("Questions, onboarding help, or bringing your group onto vSeva? We're here to help.",
     'Koi sawaal, onboarding mein madad, ya apne group ko vSeva par laana hai? Hum madad ke liye yahan hain.'),
    # footer label
    ('<span>vSeva · Captain Guide</span>', '<span>vSeva · Captain Guide (Hinglish)</span>'),
    ('vSeva · Captain Guide · 19 / 19', 'vSeva · Captain Guide (Hinglish) · 19 / 19'),
]

# contents page: titles only inside the toc block
TOC = {
    'Install the vSeva app': 'vSeva app install karein', 'What vSeva does': 'vSeva kya karta hai',
    'Roles in a group': 'Group mein roles', 'Getting started': 'Shuruaat', 'The first two screens': 'Pehli do screens',
    'Approve Vihars': 'Vihar approve karein', 'Record a Vihar': 'Vihar record karein', 'Record a Vihar (3–4)': 'Vihar record karein (3–4)',
    'Your statistics': 'Aapke statistics', 'Sankalp & Vihar Year': 'Sankalp &amp; Vihar Year', 'Seamless Contact': 'Aasaan Sampark',
    'Records & sharing': 'Records &amp; sharing', "FAQ's": 'Sawaal &amp; Jawaab',
}

bad = [a for a, _ in T if a not in doc]
if bad:
    sys.exit('not found in captain-guide.html:\n  ' + '\n  '.join(b[:90] for b in bad))
for a, b in T:
    doc = doc.replace(a, b)


def toc(m):
    block = m.group(0)
    for a, b in TOC.items():
        block = block.replace(f'<span>{a}</span>', f'<span>{b}</span>')
    return block


doc = re.sub(r'<div class="toc">.*?</div>', toc, doc, count=1, flags=re.S)

html_path = here / 'captain-guide-hinglish.html'
html_path.write_text(doc, encoding='utf-8')
pdf_path = here / 'vSeva Captain Guide (Hinglish).pdf'
subprocess.run([r'C:\Program Files\Google\Chrome\Application\chrome.exe', '--headless=new', '--disable-gpu',
                '--no-pdf-header-footer', '--virtual-time-budget=15000', f'--print-to-pdf={pdf_path}',
                html_path.as_uri()], check=True, capture_output=True)
# The website's copy (vseva.vjas.in guides, GUIDES in brands/vseva/site/content.ts).
shutil.copyfile(pdf_path, here.parent.parent / 'public' / 'vseva-site' / 'vSeva-Captain-Guide-Hinglish.pdf')
print('ok ->', pdf_path.name, '+ public/vseva-site/vSeva-Captain-Guide-Hinglish.pdf')
