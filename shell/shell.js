// keo shell page logic: the other end of the world bridge. The world is started by keo-gate.js, once it knows how.
//
// The world runs in a sandboxed iframe (world.html): opaque origin, no storage, no passkeys. This page is the extension's
// own origin and has them all, so it serves the world's requests:
//   - tagged requests {keo:1, id, op, args}: init / ls.* / idb.* (persistent storage, shell-store.js) and
//     webauthn.* (passkey ceremonies run here, results sent back as plain data);
//   - untagged {id, op, args}: the identity vault protocol. IdentityVaultBridge (in the world) posts these to its parent;
//     they are forwarded to vault.html (an extension page in a child iframe, running IdentityVaultFrame.js unchanged,
//     with the shell as its parent) and the replies go back to the world untouched.
// Who may talk: only the world frame (event.source) and the vault frame. Anything else is ignored.
// The world is less trusted than this page: the handlers below take plain data and never evaluate anything it sends.
(function () {
  'use strict';
  var world = document.getElementById('world');
  var vault = document.getElementById('vault');
  var EXT_ORIGIN = location.origin;

  // How the world was asked to start (keo-gate.js decides, see there). The world gets it in the handshake and can read the
  // public part of the session again with session.current; it cannot change either.
  var startup = null;

  function toWorld(msg, transfer) { try { world.contentWindow.postMessage(msg, '*', transfer || []); } catch (e) {} }   // '*': the world's origin is opaque
  function replyOk(id, result, transfer) { toWorld({ keo: 1, id: id, ok: true, result: result }, transfer); }
  // The ops whose ANSWER is one buffer, made for that answer and kept nowhere else in this page: it is handed to the world instead of copied
  // (a copy of a 4 MiB chunk costs this page's thread tens of milliseconds, and a hand-over next to nothing), which detaches it here. Listing an
  // op is a promise about the function behind it: it must return a buffer it does not hold on to (not a cache, not a view's whole backing
  // store shared with anything else). Anything not listed is copied as before.
  var GIVES_ANSWER = { 'library.fileRead': true };
  function replyErr(id, e) {
    toWorld({ keo: 1, id: id, ok: false, error: { name: (e && e.name) || 'Error', message: String((e && e.message) || e).slice(0, 400) } });
  }

  // ---- WebAuthn ----
  // Plain-data form of a PublicKeyCredential (the object itself cannot be sent). The world rebuilds the methods.
  function serializeCredential(cred) {
    var resp = cred.response, out = {
      id: cred.id, rawId: cred.rawId, type: cred.type, authenticatorAttachment: cred.authenticatorAttachment || null,
      clientExtensionResults: cred.getClientExtensionResults(), response: {}
    };
    ['clientDataJSON', 'attestationObject', 'authenticatorData', 'signature', 'userHandle'].forEach(function (k) {
      if (resp[k] !== undefined && resp[k] !== null) out.response[k] = resp[k];
    });
    if (typeof resp.getTransports === 'function') out.response.transports = resp.getTransports();
    if (typeof resp.getPublicKey === 'function') out.response.publicKey = resp.getPublicKey();
    if (typeof resp.getPublicKeyAlgorithm === 'function') out.response.publicKeyAlgorithm = resp.getPublicKeyAlgorithm();
    if (typeof resp.getAuthenticatorData === 'function') out.response.authenticatorDataGetter = resp.getAuthenticatorData();
    return out;
  }

  // Making or joining a constellation needs a name on at least one host (the owner's rule): the host keeps the constellation's updates and the
  // person's mailbox, so somebody with no name anywhere has nowhere for either. It reads only what THIS device kept (keo-hostclient.js `records`,
  // no network), so a device that holds no record is told the same, whatever the host would say. A name that was left or moved is no longer kept
  // there at all (keo-hostclient.js release and move delete it), so it does not count; the test of `status` is a second guard that, as the store is
  // written today, never fires: every kept record is an active one.
  // It must not be used to decide whether a host will take a request (the host's own rules do that) or for adding a friend, which needs no name.
  function needHostName() {
    return window.keoHostClient.records().then(function (list) {
      if (!list.some(function (r) { return r.status === 'active'; })) {
        throw new Error('You need a name on a host first. A constellation lives on a host, which keeps its updates and your mailbox. Open My profile from the Identity menu and press Manage next to webID to claim one.');
      }
    });
  }

  // How a host takes in new names, read BEFORE a person is asked to claim there (keo-hostclient.js registration: one plain GET, no passkey), so that a host which is
  // closed is said in words before any question or passkey, and a host that decides by approval is said in the question. -> 'open' | 'approval' | 'closed', or
  // null when the host does not say (an older host, one that is down, or one that answers wrongly: the claim itself then tells what happened). A name this device
  // already holds at that address is a refresh, which the host never holds up, so it gets 'refresh' whatever the host says.
  // It must not be used to decide whether a host WILL take a claim: the host's own rules do that when the claim arrives.
  function admissionOf(host, address) {
    var hc = window.keoHostClient;
    return hc.records().then(function (list) { return list.some(function (x) { return x.address === address && x.status === 'active'; }); }, function () { return false; }).then(function (held) {
      if (held) return 'refresh';
      return hc.registration({ host: host }).then(function (r) { return r.registration; }, function () { return null; });
    });
  }
  var APPROVAL_NOTE = ' This host asks the hosts who run it before it gives out a name, so your request waits for their answer.';
  // The words of the question before a page is published, from a plan THIS page built (keo-hostclient.js publishPlan): what goes public by kind and size (never the
  // values: the person's own profile window shows those), how many items are not sent, which version this is and what it replaces. A plan with nothing public is
  // said as it is: it takes down what was shown before.
  function publishWords(p) {
    var f = p.summary, FL = { displayName: 'your name', pronouns: 'your pronouns', bio: 'your bio', sunSign: 'your sun sign', moonSign: 'your moon sign', risingSign: 'your rising sign', ethAddress: 'your wallet address' };
    var labels = f.fields.map(function (id) {
      return id === 'links' ? (f.links === 1 ? '1 link' : f.links + ' links') : id === 'socialAccounts' ? (f.accounts === 1 ? '1 account' : f.accounts + ' accounts') : (FL[id] || id);
    });
    if (f.orbit) labels.push('your orbit (status and spotlights)');
    if (f.picture) labels.push('your picture');
    if (f.banner) labels.push('your banner');
    if (f.badges) labels.push(f.badges === 1 ? '1 badge' : f.badges + ' badges');
    var list = labels.length > 1 ? labels.slice(0, -1).join(', ') + ' and ' + labels[labels.length - 1] : labels[0];
    var kb = Math.max(1, Math.ceil(p.pieceBytes / 1024));
    return 'Your webputer asked for this. If you did not just press Publish, press Cancel. keo sends the host ' + p.host + ' ' +
      (labels.length ? 'a signed copy of what you chose to show to anyone: ' + list + '. Anyone who can reach that host can see it there: drawn as a page at ' + p.host + '/@' + p.name + ', and as plain data at ' + p.host + '/@' + p.name + '/manifest. Once published it cannot be taken back. '
        : 'a signed page with nothing in it, because you have set nothing to Anyone. ' + (p.replaces ? 'It takes the place of the page published now, so what you showed before is no longer shown. ' : '')) +
      (p.privateCount ? p.privateCount + (p.privateCount === 1 ? ' other item is' : ' other items are') + ' not set to Anyone, so ' + (p.privateCount === 1 ? 'it is' : 'they are') + ' not sent. ' : '') +
      'This is version ' + p.seq + (p.resume ? ', carrying on a send that was cut short' : p.replaces ? ' and takes the place of version ' + p.replaces : '') + '. ' +
      (p.pieceBytes ? 'Your ' + (f.picture && f.banner ? 'picture and banner' : f.picture ? 'picture' : 'banner') + ' (' + kb + ' KB) ' + (f.picture && f.banner ? 'are' : 'is') + ' sent after the page, in pieces, unless the host already holds ' + (f.picture && f.banner ? 'them' : 'it') + '. ' : '') +
      'Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.';
  }
  var shortOf = function (did) { return did.length > 26 ? did.slice(0, 16) + '...' + did.slice(-6) : did; };

  // Running a host (keo-hostclient.js admin; keo-server lib/admin.js). The world can only ASK: this page checks every field as the host does, puts the question to
  // the person, worded from what it checked itself, and only then sends one signed request. A READ is asked about only when the passkey would be asked for it (no
  // certificate for that host held yet in this session): later reads are silent, as they send nothing new. A WRITE and the claim of a host always ask. Nobody needs a
  // name on a host to run it, so there is no gate on names here; the host says no, in its words, to anybody who is not one of the people who run it. The world is
  // given the host's answer as plain data (names, states, other people's identities where an admin needs them) and never a key, a certificate or a statement.
  var ADMIN_WORLD_OPS = { 'host.admin.me': 'me', 'host.admin.claim': 'claim', 'host.admin.policy': 'set-policy', 'host.admin.requests': 'requests', 'host.admin.decide': 'decide',
    'host.admin.names': 'names', 'host.admin.admins': 'admins', 'host.admin.add': 'add-admin', 'host.admin.remove': 'remove-admin',
    'host.admin.constellations': 'constellations', 'host.admin.unlist': 'unlist', 'host.admin.relist': 'relist', 'host.admin.copies': 'copies', 'host.admin.status': 'status' };
  var POLICY_WORDS = { open: 'Anybody may be given a name there.', approval: 'New people wait until the hosts who run it say yes.', closed: 'Nobody new is given a name.' };
  var READ_WORDS = { me: 'whether you run it', requests: 'who is asking for a name', names: 'which names it has given out', admins: 'who runs it',
    constellations: 'which constellations it holds', copies: 'which copies of constellations from other hosts it keeps', status: 'how many names, constellations and copies it holds' };
  function adminQuestion(op, host, f, holds) {
    var tail = ' Your passkey is asked once (twice if your identity has quantum-safe keys) to vouch for this device to that host.', sure = 'Your webputer asked for this. If you did not just ask for it yourself, choose Cancel. ';
    if (READ_WORDS[op]) {
      if (holds) return null;
      return { title: 'Look at how ' + host + ' is run?', yes: 'Look', no: 'Cancel', safe: true,
        text: sure + 'keo sends the host ' + host + ' a signed request that asks, in your name, ' + READ_WORDS[op] + '.' + tail + ' The host learns which identity is asking, and answers only the people who run it. Nothing is changed.' };
    }
    if (op === 'claim') return { title: 'Become the owner of ' + host + '?', yes: 'Become the owner', no: 'Cancel', safe: true,
      text: sure + 'keo sends the host ' + host + ' a signed request with the one-time code you typed, to make this identity the owner of the host. The owner decides who is let in and who else helps run it.' + tail };
    if (op === 'set-policy') return { title: 'Change how ' + host + ' takes in new names?', yes: 'Change it', no: 'Cancel', safe: true,
      text: sure + 'keo sends the host ' + host + ' a signed request to set it to "' + f.policy + '". ' + POLICY_WORDS[f.policy] + ' Names already given are not touched. You can change it back.' + tail };
    if (op === 'decide') return { title: (f.accept ? 'Say yes to' : 'Turn down') + ' the request for the webID ' + f.name + '@' + host + '?', yes: f.accept ? 'Say yes' : 'Turn it down', no: 'Cancel', safe: f.accept,
      text: sure + 'keo sends the host ' + host + ' a signed request that ' + (f.accept ? 'accepts' : 'turns down') + ' the request of ' + shortOf(f.target) + ' for the webID ' + f.name + '@' + host + '. ' +
        (f.accept ? 'They are then able to claim it, by asking again.' : 'They are told so if they ask again.') + tail };
    if (op === 'add-admin') return { title: 'Let ' + (f.name !== undefined ? f.name : shortOf(f.target)) + ' help run ' + host + '?', yes: 'Add', no: 'Cancel', safe: true,
      text: sure + 'keo sends the host ' + host + ' a signed request that makes ' + (f.name !== undefined ? 'the identity holding the name ' + f.name + ' there' : 'the identity ' + shortOf(f.target)) + ' one of the people who run it. They can then decide who is let in. Only you, as the owner, can take them off again.' + tail };
    if (op === 'unlist') return { title: 'Take the constellation ' + f.name + ' off the list of ' + host + '?', yes: 'Take it off', no: 'Cancel', safe: false,
      text: sure + 'keo sends the host ' + host + ' a signed request that takes the constellation ' + f.name + ' off its list of constellations. Nobody looking through the list will find it, and its owner cannot put it back until you say so. Its people and its posts are not touched.' + tail };
    if (op === 'relist') return { title: 'Let the owner of ' + f.name + ' list it again on ' + host + '?', yes: 'Allow it', no: 'Cancel', safe: true,
      text: sure + 'keo sends the host ' + host + ' a signed request that lets the owner of the constellation ' + f.name + ' put it on the list of ' + host + ' again. This does not put it back: the owner has to do that.' + tail };
    return { title: 'Stop ' + (f.name !== undefined ? f.name : shortOf(f.target)) + ' helping run ' + host + '?', yes: 'Take off', no: 'Cancel',
      text: sure + 'keo sends the host ' + host + ' a signed request that takes ' + (f.name !== undefined ? 'the identity holding the name ' + f.name + ' there' : 'the identity ' + shortOf(f.target)) + ' off the people who run it. Their names and the constellations they made stay as they are.' + tail };
  }
  function hostAdmin(op, a) {
    var hc = window.keoHostClient;
    a = a || {};
    var host = typeof a.host === 'string' ? a.host.trim().toLowerCase() : a.host;
    var bad = hc.hostError(host), inp = bad ? null : hc.adminInput(op, a);
    if (bad || inp.error) return Promise.reject(new Error(bad || inp.error));
    return window.keoIdentity.current().then(function (s) {
      if (!s) throw new Error('Sign in first.');
      var q = adminQuestion(op, host, inp.fields, hc.holdsCertificate(host));
      if (!q) return true;
      q.did = s.did; q.label = s.label;
      return window.keoConfirm.ask(q);
    }).then(function (yes) {
      if (!yes) throw new Error('Not done: it was not confirmed.');
      return hc.admin(Object.assign({ op: op, host: host }, inp.fields));
    });
  }

  // The two questions of a key change and of opening the keys that wait, shared by the world's ops (cx.keychange, cx.approve) and by the call panel's own buttons
  // (window.keoCxCallOps, below): the same question, the same refusals; only the first words say who asked.
  // REACTIONS ask ONCE for each constellation and sign-in, not every time: a star is cheap to take back, and a question on every click would make the button unusable. A "yes" lets
  // the world in this page react (and take its reactions back) in that one constellation until the session ends; a "no" is remembered by keo-confirm.js like any other and grants nothing.
  // The memory holds only a session id and an address, is never given to the world, and is dropped by sign-out (the line that resets the shell's pieces, below).
  var reactGranted = {};
  // LINES OF CHAT ask once the same way (cx.say): a "yes" lets the world in this page send chat lines in that one room until the session ends; same key, same drop at sign-out.
  var sayGranted = {};
  // ANSWERS TO THE NEXT EVENT (cx.rsvp) ask once the same way: a "yes" lets the world in this page send answers (and change them) in that one constellation until the session ends.
  var rsvpGranted = {};
  // The one place the shell asks keo-identity.js for an identity's backup file: for the copies keoBackupDest writes (when an identity is made, when its log grows, on Back up now).
  function exportCopy(x) { return window.keoIdentity.exportBackup(x); }
  function reactKey(sid, address) { return sid + '|' + address; }

  function cxApprove(own) {
      var v = window.keoCxView;
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        return window.keoConfirm.ask({
          title: 'Open the keys waiting for you?', did: s.did, label: s.label, yes: 'Open keys', no: 'Cancel', safe: true,
          text: (own ? 'You pressed Approve new key in the call panel. If you did not, press Cancel. ' : 'Your webputer asked for this. If you did not just press Approve, press Cancel. ') + 'keo asks for your passkey once, then opens the keys that were made for you in the constellations on your list. ' +
            'Each host is asked for the copy made for you, so it sees which identity asks.'
        });
      }).then(function (yes) {
        if (!yes) throw new Error('Not opened: it was not confirmed.');
        return window.keoIdentity.approveGroupKeys();
      }).then(function (run) {
        return v.fromRun(run).then(function (view) { return { summary: v.summary(run), view: view }; });
      });
    }
  function cxKeychange(a, own) {
      var v = window.keoCxView, p = v.parse(a && a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      if (own) v.forget();      // the call panel has just read this constellation itself: a status kept a few seconds ago must not say no key is due
      return v.survey(0).then(function (view) {
        var row = (view.rows || []).filter(function (r) { return r.address === p.address; })[0];
        if (!row || !row.due) throw new Error('No key change is waiting for you to make in ' + p.address + '.');
        return window.keoIdentity.current().then(function (s) {
          if (!s) throw new Error('Sign in first.');
          var n = row.due.people, people = n === 1 ? '1 person' : n + ' people';
          var what = row.due.reason === 'create' ? 'makes the first key of the constellation, for you' : row.due.reason === 'remove' ? 'makes a new key for the ' + people + ' still in, so the person who left cannot read what is posted next'
            : 'gives the key to ' + people + ' who came in since the last one, so they can read';
          return window.keoConfirm.ask({
            title: 'Give out the key of ' + p.address + '?', did: s.did, label: s.label, yes: 'Give the key', no: 'Cancel', safe: true,
            text: (own ? 'You pressed Renew key in the call panel. If you did not, press Cancel. keo ' : 'Your webputer asked for this. If you did not just press Give the key, press Cancel. keo ') + what + '. The key is sealed to each person\'s own mail key before it is sent, so the host never holds it. ' +
              'Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to the host ' + p.host + '.'
          });
        });
      }).then(function (yes) {
        if (!yes) throw new Error('Not given: it was not confirmed.');
        return window.keoCxWrite.keychange({ address: p.address });
      });
    }

  function pqTimes(n) { return ({ 3: 'three times', 4: 'four times' })[n] || n + ' times'; }
  // What the Quantum-safe keys section needs, worked out from the signed-in identity's kept log alone (no passkey). `did` stays in this page: only `view` goes to the world.
  function pqRead() {
    return window.keoIdentity.current().then(function (s) {
      if (!s) throw new Error('Sign in first.');
      return Promise.all([window.keoIdentity.pqState(), window.keoIdentity.mailKeyState()]).then(function (r) {
        var ps = r[0], ms = r[1], act = ps.canRotate ? 'rotate' : ps.canPublish ? (ms.canPublish ? 'publishBoth' : 'publish') : null;
        return { did: s.did, view: { show: ps.switchedOn === true, hasKeys: ps.hasKeys, version: ps.version, mailVersion: ms.version, act: act, prompts: act === 'publishBoth' ? 4 : act ? 3 : 0,
          severalPasskeys: ps.severalPasskeys === true, allUsed: ps.allUsed === true, thisDeviceCanSign: ps.thisDeviceCanSign === true } };
      });
    });
  }

  window.keoCxCallOps = { renew: function (a) { return cxKeychange(a, true); }, approve: function () { return cxApprove(true); } };

  var OPS = {
    init: function () {
      // The overlay is read-only for the world: this is the only way it gets one, and no op writes it. If it cannot be read the
      // world starts from the package alone.
      return Promise.all([window.keoStore.lsAll(), window.keoOverlay.all().catch(function () { return {}; })]).then(function (r) {
        return { localStorage: r[0], overlay: r[1], extensionId: location.hostname, origin: EXT_ORIGIN, startup: startup };
      });
    },
    'ls.apply': function (a) { return window.keoStore.lsApply(a); },
    'idb.list': function () { return window.keoStore.idbList(); },
    'idb.load': function (a) { return window.keoStore.idbLoad(String(a.name)); },
    'idb.apply': function (a) { return window.keoStore.idbApply(String(a.name), a.ops || []).then(function () { return true; }); },
    'webauthn.create': function (a) { return navigator.credentials.create({ publicKey: a.publicKey }).then(serializeCredential); },
    'webauthn.get': function (a) { return navigator.credentials.get({ publicKey: a.publicKey }).then(serializeCredential); },
    'webauthn.uvpaa': function () { return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); },
    'webauthn.capabilities': function () {
      return typeof PublicKeyCredential.getClientCapabilities === 'function' ? PublicKeyCredential.getClientCapabilities() : {};
    },
    // Local identities (keo-identity.js). The world passes plain data and gets plain data back; the
    // passkey ceremonies, the account secret and the keys never leave this page. Each op names its fields explicitly so a
    // hostile world cannot reach anything the identity module does not expose.
    // Making an identity also saves its first backup copy, as the person chose in the window before it: 'folder' (the folder chosen with backup.pick), 'download' (the
    // browser's downloads) or anything else for none. A copy that could not be saved never undoes the identity: the answer says so in `backup`.
    'identity.create': function (a) {
      var mode = a && (a.backup === 'folder' || a.backup === 'download') ? a.backup : 'skip';
      return window.keoIdentity.create({ label: a.label }).then(function (out) {
        return window.keoBackupDest.afterCreate(out.did, mode, exportCopy).then(function (b) { out.backup = b; return out; });
      });
    },
    // The folder the backup goes to. The world can only ASK for it to be chosen: this page puts its own question first (the browser's folder chooser needs a click this page
    // sees, and the person should know who asked), and the answer is the folder's NAME, never a handle or a path. `state` is { folder, lost }: see keo-backupdest.js.
    'backup.state': function () { return window.keoBackupDest.state(); },
    'backup.pick': function () {
      return window.keoConfirm.ask({
        title: 'Choose a folder for your backup?', yes: 'Choose folder …', no: 'Cancel', safe: true,
        text: 'Your webputer asked for this. keo will ask the browser to show its folder chooser, and will keep a copy of your identity\'s backup file in the folder you choose. If you did not just press Choose folder, press Cancel.'
      }).then(function (yes) {
        if (!yes) throw new Error('No folder was chosen: it was not confirmed.');
        return window.keoBackupDest.pick();
      });
    },
    // The notice that a backup copy is owed, and Back up now. Both are about the identity that is signed in and are ordinary reads and one question: no passkey is asked, and
    // the world gets sentences and a folder NAME, never a handle, a path, a DID or a file's contents.
    //   backup.notice -> { show, text, needsOk, folder }   `show` only when a folder is chosen and a copy is owed (see keoBackupDest.status); nothing for a signed-out page
    //   backup.now    -> { folder, name, events }          ONE question, then one more copy in the folder (written even when nothing changed); when the browser wants the
    //                                                       person's OK to write there again, the question says so and the click on it is that OK
    'backup.notice': function () {
      return window.keoIdentity.current().then(function (s) {
        if (!s) return { show: false, text: null, needsOk: false, folder: null };
        return window.keoIdentity.eventCount({ did: s.did }).then(function (n) { return window.keoBackupDest.status(s.did, n); }).then(function (st) {
          return { show: st.owed === true, text: st.owed ? st.text : null, needsOk: st.owed === true && st.needsOk === true, folder: st.folder || st.lost || null };
        });
      });
    },
    'backup.now': function () {
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        return window.keoBackupDest.state().then(function (st) {
          var name = st.folder || st.lost;
          if (!name) throw new Error('No backup folder is chosen.');
          return window.keoConfirm.ask({
            title: 'Save a backup copy now?', yes: 'Save a copy', no: 'Cancel', safe: true,
            text: 'Your webputer asked for this. keo will save one more backup file of your identity in the folder ' + name + (st.lost ? ', and the browser will first ask for your OK to write there again' : '') + '. Old copies are never deleted. If you did not just press Back up now, press Cancel.'
          }).then(function (yes) {
            if (!yes) throw new Error('No copy was made: it was not confirmed.');
            return window.keoBackupDest.copyNow(s.did, exportCopy, true);
          });
        });
      });
    },
    // The Backup tab of the Settings window (kernel BackupTab, over LocalIdentity). All of them are about the identity that is signed in; none asks the passkey; the world gets
    // sentences, times, counts, a folder NAME and the names of this identity's own copy files, never a handle, a path, a DID or a file's contents.
    //   backup.overview -> { kind, folder, lastCopy, count, more, copies: [{ name, at, dayOnly, bytes }], text, downloadedAt }     see keoBackupDest.overview
    //   backup.allow    -> { folder, lost }     ONE question, then the browser's own OK to use the folder again (the click on the question's button is the click it wants)
    //   backup.download -> { name, folder }     ONE question, then one of this identity's copies in the folder is handed to the browser's downloads
    //   backup.file     -> { name }             ONE question, then a fresh backup file made now is handed to the browser's downloads (no folder needed)
    'backup.overview': function () {
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        return window.keoIdentity.eventCount({ did: s.did }).then(function (n) { return window.keoBackupDest.overview(s.did, n); });
      });
    },
    'backup.allow': function () {
      return window.keoBackupDest.state().then(function (st) {
        var name = st.folder || st.lost;
        if (!name) throw new Error('No backup folder is chosen.');
        return window.keoConfirm.ask({
          title: 'Let keo use ' + name + ' again?', yes: 'Allow', no: 'Cancel', safe: true,
          text: 'Your webputer asked for this. The browser lets a page use a folder only for a while, and keo needs its OK again to save and list backup copies in ' + name + '. keo will ask the browser now. If you did not just press Allow, press Cancel.'
        }).then(function (yes) {
          if (!yes) throw new Error('Not allowed: it was not confirmed.');
          return window.keoBackupDest.allow();
        });
      });
    },
    'backup.download': function (a) {
      var name = a && a.name;
      if (typeof name !== 'string' || !name || name.length > 255) return Promise.reject(new Error('Choose one of the copies.'));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        if (!window.keoBackupDest.ownName(s.did, name)) throw new Error('That is not one of this identity\'s backup copies.');
        return window.keoBackupDest.state().then(function (st) {
          var folder = st.folder || st.lost;
          if (!folder) throw new Error('No backup folder is chosen.');
          return window.keoConfirm.ask({
            title: 'Download this backup copy?', yes: 'Download', no: 'Cancel', safe: true,
            text: 'Your webputer asked for this. keo will hand your browser the file ' + name + ' from the folder ' + folder + ', which goes to your browser\'s downloads. The file is no use without your passkey, but it names your identity and its devices, so keep it somewhere private. If you did not just press Download, press Cancel.'
          }).then(function (yes) {
            if (!yes) throw new Error('Not downloaded: it was not confirmed.');
            return window.keoBackupDest.downloadCopy(s.did, name);
          });
        });
      });
    },
    'backup.file': function () {
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        return window.keoConfirm.ask({
          title: 'Download a backup file?', yes: 'Download', no: 'Cancel', safe: true,
          text: 'Your webputer asked for this. keo will make a backup file of your identity now and hand it to your browser\'s downloads. keo cannot see afterwards where it went. The file is no use without your passkey, but it names your identity and its devices, so keep it somewhere private. If you did not just press Download, press Cancel.'
        }).then(function (yes) {
          if (!yes) throw new Error('Not downloaded: it was not confirmed.');
          return window.keoBackupDest.saveFile(s.did, exportCopy);
        });
      });
    },
    // Bringing an identity back from a backup (kernel RestoreDialog, reached from the sign-in window). The texts of the files stay in this page under opaque ids (keo-restore.js);
    // the world gets words, times, counts and those ids.
    //   restore.pick    { source: 'folder' | 'file' } -> { source, folder, file, groups: [{ label, copies: [{ id, madeAt, events, bytes, name }] }], refused: [{ name, error }], more }
    //                   ONE question, then the browser's chooser; the files are read and checked, nothing is written and no passkey is asked
    //   restore.preview { id } -> { label, createdAt, madeAt, events, alreadyHere, problem, words, folder }
    //   restore.run     { id } -> { label, events, folder, adopted }     ONE question, then the passkey ONCE; does not sign in
    //   restore.forget  {}      -> true     lets go of what was read
    'restore.pick': function (a) {
      var source = a && a.source;
      if (source !== 'folder' && source !== 'file') return Promise.reject(new Error('Choose a folder or a file.'));
      return window.keoConfirm.ask({
        title: source === 'folder' ? 'Look in a folder for a backup?' : 'Open a backup file?', yes: source === 'folder' ? 'Choose folder …' : 'Choose file …', no: 'Cancel', safe: true,
        text: 'Your webputer asked for this. keo will ask the browser to show its ' + source + ' chooser, then read ' + (source === 'folder' ? 'the keo backup files in the folder you choose' : 'the file you choose') + ' to see what it holds. Nothing is changed and no passkey is asked yet.' +
          (source === 'folder' ? ' keo will also ask the browser to let it write there, so that the folder can be kept for your new backup copies.' : '') + ' If you did not just press the button, press Cancel.'
      }).then(function (yes) {
        if (!yes) throw new Error('Nothing was chosen: it was not confirmed.');
        return window.keoRestore.pick(source);
      });
    },
    'restore.preview': function (a) { return window.keoRestore.preview(String(a && a.id)); },
    'restore.run': function (a) {
      var d = window.keoRestore.describe(String(a && a.id));
      return window.keoConfirm.ask({
        title: 'Restore ' + d.label + ' on this webputer?', yes: 'Restore', no: 'Cancel', safe: true,
        text: 'Your webputer asked for this. keo will bring the identity ' + d.label + ' back from the backup made ' + new Date(d.madeAt).toLocaleString() + '. ' + (d.pq ? 'Your passkey is asked twice: once to unlock the identity and once to approve the new key for this webputer.' : 'Your passkey is asked once.') + ' keo makes a new key for this webputer and records it in the identity\'s history; the old keys stay listed there. If you did not just press Restore, press Cancel.'
      }).then(function (yes) {
        if (!yes) throw new Error('Not restored: it was not confirmed.');
        return window.keoRestore.run(String(a && a.id));
      });
    },
    'restore.forget': function () { return window.keoRestore.forget(); },
    // The Quantum-safe keys section of the Settings window's Security tab (kernel PqKeysSection, over LocalIdentity). All of them are about the identity that is signed in. The world
    // gets words, key VERSIONS and yes or no, never a DID, a key, an event or a certificate.
    //   pq.state   -> { show, hasKeys, version, mailVersion, act, prompts, severalPasskeys, allUsed, thisDeviceCanSign }   Reads the kept log only: no question, no passkey. `show` is
    //                 false while this build has the switch off, and the section is then not drawn. `act` is what a press would do: 'publishBoth' (neither key yet: signing keys and
    //                 mail key in one act), 'publish' (the signing keys only), 'rotate' (the next version of the signing keys) or null; `prompts` is how many passkey prompts that costs.
    //   pq.publish -> { version, mailVersion, certRenewed, signInAgain, certWhy }   ONE question, then the passkey 3 or 4 times (the first keys cannot be taken back)
    //   pq.rotate  -> { version, certRenewed, signInAgain, certWhy }                ONE question, then the passkey 3 times (nothing takes a rotation back)
    'pq.state': function () { return pqRead().then(function (r) { return r.view; }); },
    'pq.publish': function () {
      return pqRead().then(function (r) {
        var v = r.view;
        if (!v.show) throw new Error('Quantum-safe keys are not switched on in this build.');
        if (v.hasKeys) throw new Error('Your identity already has quantum-safe keys.');
        if (v.severalPasskeys) throw new Error('This identity needs more than one passkey to approve a change, and keo cannot add quantum-safe keys to one yet.');
        if (v.act !== 'publish' && v.act !== 'publishBoth') throw new Error('Quantum-safe keys cannot be added to this identity now.');
        var both = v.act === 'publishBoth';
        return window.keoConfirm.ask({
          title: 'Add quantum-safe keys to your identity?', yes: 'Add the keys', no: 'Cancel',
          text: 'Your webputer asked for this. keo will publish ' + (both ? 'a signing key and a mail key' : 'a signing key') + ' for your identity, which cannot be undone. Versions of keo that do not know these keys will refuse your identity from then on. Your passkey is asked for ' + pqTimes(v.prompts) + '. If you did not just press Add quantum-safe keys, press Cancel.'
        }).then(function (yes) {
          if (!yes) throw new Error('Nothing was added: it was not confirmed.');
          return (both ? window.keoIdentity.publishKeys({ did: r.did }) : window.keoIdentity.publishPq({ did: r.did })).then(function (p) {
            var pq = both ? p.pq : p;
            return { version: pq.version, mailVersion: both && p.mailKey ? p.mailKey.version : v.mailVersion, certRenewed: p.certRenewed === true, signInAgain: p.signInAgain === true, certWhy: p.certWhy || null };
          });
        });
      });
    },
    'pq.rotate': function () {
      return pqRead().then(function (r) {
        var v = r.view;
        if (!v.show) throw new Error('Quantum-safe keys are not switched on in this build.');
        if (!v.hasKeys) throw new Error('Your identity has no quantum-safe keys to replace.');
        if (v.allUsed) throw new Error('There is no newer version of the keys to replace them with.');
        if (v.act !== 'rotate') throw new Error('The quantum-safe keys cannot be replaced now.');
        return window.keoConfirm.ask({
          title: 'Replace your quantum-safe keys?', yes: 'Replace the keys', no: 'Cancel',
          text: 'Your webputer asked for this. keo will make version ' + (v.version + 1) + ' of your signing keys, which retires version ' + v.version + ' and cannot be undone. Your other devices keep signing with version ' + v.version + ' until you sign in on each of them, and others will refuse what they sign until then. Your passkey is asked for ' + pqTimes(v.prompts) + '. If you did not just press Replace the keys, press Cancel.'
        }).then(function (yes) {
          if (!yes) throw new Error('Nothing was replaced: it was not confirmed.');
          return window.keoIdentity.rotatePq({ did: r.did }).then(function (p) {
            return { version: p.version, certRenewed: p.certRenewed === true, signInAgain: p.signInAgain === true, certWhy: p.certWhy || null };
          });
        });
      });
    },
    'identity.list': function () { return window.keoIdentity.list(); },
    'identity.rename': function (a) { return window.keoIdentity.rename({ did: a.did, label: a.label }); },
    // Removing an identity destroys its key for good, so the world can only ASK: this page puts the question to the person (worded
    // from its own record of the identity, not from anything the world sends) and nothing happens until they click Remove. It also
    // drops what the identity saved. Removing the identity that is signed in ends that session, like signing out.
    'identity.remove': function (a) {
      var did = String(a.did);
      return window.keoIdentity.list().then(function (all) {
        var rec = all.filter(function (x) { return x.did === did; })[0];
        if (!rec) throw new Error('No such identity on this device.');
        return window.keoConfirm.ask({
          title: 'Remove this identity from this device?', did: rec.did, label: rec.label, yes: 'Remove', no: 'Keep',
          text: 'Your webputer asked for this. Its keys, saved worlds, library items and messages are deleted from this device and cannot be brought back. The passkey stays in your authenticator: a web page cannot delete it.'
        });
      }).then(function (yes) {
        if (!yes) throw new Error('Not removed: it was not confirmed.');
        return window.keoIdentity.remove({ did: did });
      }).then(function () { return window.keoWorlds.purge(did); }).then(function () { return window.keoChatLog.purge(did); }).then(function () { return window.keoLibrary.purge(did); }).then(function () { return window.keoContacts.purge(did); }).then(function () { return window.keoWiki.purge(did); }).then(function () { return window.keoProfile.purge(did); }).then(function () { return window.keoBadges.purge(did); }).then(function () { return window.keoStudio.purge(did); }).then(function () { return window.keoEpochKeys.purge(did); }).then(function () { return window.keoCxList.purge(did); }).then(function () { return window.keoHostClient.purge(did); }).then(function () {
        return window.keoIdentity.current();
      }).then(function (s) {
        if (!s || s.did !== did) return true;
        return window.keoIdentity.signOut().then(function () { setTimeout(function () { location.reload(); }, 0); return true; });
      });
    },
    // The world may sign in only while nobody is: it cannot swap the identity a person chose on the sign-in screen.
    'identity.signIn': function (a) {
      return window.keoIdentity.current().then(function (s) {
        if (s) throw new Error('Already signed in as ' + s.label + '. Sign out first.');
        return window.keoIdentity.signIn({ did: a.did });
      });
    },
    // The public part of the session (DID, label, expiry, the delegation certificate), or null.
    'session.current': function () { return window.keoIdentity.current(); },
    // Ends the session and shows the sign-in screen again. The world may ask: it only lowers what the world can do.
    'session.signOut': function () { return window.keoIdentity.signOut().then(function () { setTimeout(function () { location.reload(); }, 0); return true; }); },
    // Saved worlds, encrypted under the signed-in identity (keo-worlds.js). `doc` is the whole saved page as text.
    'world.save': function (a) { return window.keoWorlds.save({ name: a.name, doc: a.doc, template: a.template }); },
    'world.list': function () { return window.keoWorlds.list(); },
    'world.load': function (a) { return window.keoWorlds.load({ name: a.name }); },
    'world.last': function () { return window.keoWorlds.last(); },
    'world.setLast': function (a) { return window.keoWorlds.setLast({ name: a.name }); },
    'world.remove': function (a) { return window.keoWorlds.remove({ name: a.name }); },
    // Which saved worlds show which library files: { <file id>: [world name, ...] } for the ids asked. Names of the identity's own worlds only.
    'world.usedIn': function (a) { return window.keoWorlds.usedIn({ ids: a.ids }); },
    // The library: whether a name is taken, a new name for a world, its tags and note, a copy, and a search over names, tags, notes
    // and the text inside the worlds. All of it is the signed-in identity's own and returns plain data (names, tags, short snippets).
    'world.has': function (a) { return window.keoWorlds.has({ name: a.name }); },
    'world.rename': function (a) { return window.keoWorlds.rename({ from: a.from, to: a.to }); },
    'world.meta': function (a) { return window.keoWorlds.setMeta({ name: a.name, tags: a.tags, note: a.note }); },
    'world.duplicate': function (a) { return window.keoWorlds.duplicate({ from: a.from, to: a.to }); },
    'world.search': function (a) { return window.keoWorlds.search({ query: a.query }); },
    // Wiki pages (keo-wikipages.js): list the pages this device holds, open one for editing, hand over what an editing session changed, close
    // it. The world only ever ASKS: the shell builds each signed event itself from the bytes the editor changed, under a client id it made
    // up for that session, adds it to the sealed store and answers what the store made of it, so the world is never the judge of its own
    // edit and cannot sign anything it chooses. `update` is a Yjs update (bytes), `n` the editor's own count of its saves.
    'wiki.list': function () { return window.keoWiki.pages().list(); },
    // Which pages mention some words, best first, with a piece of the text around the first match (the shell reads the pages' text; the
    // world is given no text but those snippets).
    'wiki.search': function (a) { return window.keoWiki.pages().search({ query: a.query }); },
    // A page to READ: its text and what its reading view shows (who wrote it, when it last changed), with no editing session.
    'wiki.read': function (a) { return window.keoWiki.pages().read({ name: a.name, id: a.id }); },
    // Deleting one of the person's own pages, with its whole history, from this device. The shell checks that the page is the signed-in
    // identity's own and refuses a page someone else made. It does not put the question to the person: the world does, in words that
    // say the history goes too, as it does for removing a saved world or a library file (world.remove, library.fileRemove), which are
    // the identity's own data in the same way. Unlike removing an identity, nothing here destroys a key.
    'wiki.delete': function (a) { return window.keoWiki.pages().remove({ id: a.id }); },
    // A page saved as a file on the computer ("markdown" or "html"): the shell makes the file from the stored page and hands it to the
    // browser's download; the world is answered with the file's name and size, never its bytes.
    'wiki.export': function (a) { return window.keoWiki.exportPage({ id: a.id, format: a.format }); },
    'wiki.open': function (a) { return window.keoWiki.pages().open({ name: a.name, id: a.id }); },
    'wiki.edit': function (a) { return window.keoWiki.pages().edit({ session: a.session, n: a.n, update: a.update }); },
    'wiki.close': function (a) { return window.keoWiki.pages().close({ session: a.session }); },
    // The wiki's index says which page it shows ({ id } or { name }, or nothing for none), so that a refresh comes back to it.
    'wiki.here': function (a) { return wikiHere(a); },
    // The small objects the runtime's own apps keep (books, albums, folders), encrypted under the signed-in identity (keo-library.js).
    // `doc` is one object the world built; the shell checks whose it is and what kind, and stores it as it is.
    'library.get': function (a) { return window.keoLibrary.get({ objId: a.objId }); },
    'library.put': function (a) { return window.keoLibrary.put({ objId: a.objId, doc: a.doc }); },
    // Files the apps keep by their hash (a picture, say): the bytes go in and out as an ArrayBuffer, and the shell checks the hash.
    'library.blobPut': function (a) { return window.keoLibrary.putBlob({ cid: a.cid, bytes: a.bytes }); },
    'library.blobGet': function (a) { return window.keoLibrary.getBlob({ cid: a.cid }); },
    'library.blobRemove': function (a) { return window.keoLibrary.removeBlob({ cid: a.cid }); },
    // Files too big for one message: announced, sent in order in chunks, finished (the shell names the file by the hash of its bytes
    // itself), then read back chunk by chunk. Plain data in and out; the shell holds one chunk at a time.
    'library.fileBegin': function (a) { return window.keoLibrary.fileBegin({ name: a.name, type: a.type, size: a.size }); },
    'library.fileChunk': function (a) { return window.keoLibrary.fileChunk({ upload: a.upload, n: a.n, bytes: a.bytes }); },
    'library.fileEnd': function (a) { return window.keoLibrary.fileEnd({ upload: a.upload }); },
    'library.fileAbort': function (a) { return window.keoLibrary.fileAbort({ upload: a.upload }); },
    'library.fileInfo': function (a) { return window.keoLibrary.fileInfo({ id: a.id }); },
    'library.fileRead': function (a) { return window.keoLibrary.fileRead({ id: a.id, n: a.n }); },
    'library.fileSearch': function (a) { return window.keoLibrary.fileSearch({ query: a.query, type: a.type, folder: a.folder, sort: a.sort, limit: a.limit, offset: a.offset }); },
    // A copy of a file saved to the computer as a download made by this page (the world's frame cannot download).
    'library.fileSave': function (a) { return window.keoLibrary.fileSave({ id: a.id }); },
    // Show a file kept where it lies in its folder (desktop app only). Answers { ok: true }: never a path.
    'library.fileShow': function (a) { return window.keoLibrary.fileShow({ id: a.id }); },
    // The small picture shown for a picture file: the world makes it, the shell keeps it sealed (a cache: see keo-library.js).
    'library.thumbPut': function (a) { return window.keoLibrary.thumbPut({ id: a.id, bytes: a.bytes }); },
    'library.thumbGet': function (a) { return window.keoLibrary.thumbGet({ ids: a.ids }); },
    // The highlights and notes a person made on a PDF: a sealed record beside the file (keo-library.js), checked field by field.
    'library.noteGet': function (a) { return window.keoLibrary.noteGet({ id: a.id }); },
    'library.notePut': function (a) { return window.keoLibrary.notePut({ id: a.id, doc: a.doc }); },
    'library.fileRemove': function (a) { return window.keoLibrary.fileRemove({ id: a.id }); },
    // The names and folders of the files (the My files window): a name and a folder are fields of the sealed record, changed here.
    'library.fileRename': function (a) { return window.keoLibrary.fileRename({ id: a.id, name: a.name }); },
    'library.fileMove': function (a) { return window.keoLibrary.fileMove({ ids: a.ids, folder: a.folder }); },
    'library.folderCreate': function (a) { return window.keoLibrary.folderCreate({ name: a.name, parent: a.parent }); },
    'library.folderRename': function (a) { return window.keoLibrary.folderRename({ id: a.id, name: a.name }); },
    'library.folderDelete': function (a) { return window.keoLibrary.folderDelete({ id: a.id }); },
    'library.folderList': function () { return window.keoLibrary.folderList(); },
    'library.space': function () { return window.keoLibrary.space(); },
    // A file kept where it lies (desktop app only, keo-point.js). The world can only ASK: this page puts the question to the person, opens
    // the system's file chooser on their click and does the reading. No path comes in or goes out; the answer is what a library file is.
    // Receiving files from a phone over the local network (keo-phone.js, desktop app only). The window is the world's; the QUESTION about every batch
    // is the shell's, and no op answers it (the world is less trusted: it must not be able to say yes for the person). No op returns a file name or a byte.
    'phone.available': function () { return window.keoPhone.available(); },
    'phone.start': function () { return window.keoPhone.start(); },
    'phone.stop': function () { return window.keoPhone.stop(); },
    'phone.state': function () { return window.keoPhone.state(); },
    'library.pointAvailable': function () { return window.keoPoint.available(); },
    'library.point': function () { return window.keoPoint.start(); },
    // A read of the music catalogue's search or lookup (keo-catalog.js): the world cannot read it itself, the shell can. Signed in only.
    'catalog.get': function (a) {
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in to look something up.');
        return window.keoCatalog.get({ url: a.url });
      });
    },
    // The identity's own small settings (encrypted with its worlds): only the names keo-worlds.js allows.
    // The identity's own profile (keo-profile.js): name, bio, picture, links and the rest of what the profile window shows, kept sealed on this
    // device. The shell checks every field and refuses what is not one; nothing is sent anywhere. Signed in only.
    'profile.get': function () { return window.keoProfile.get(); },
    // `a.who` is optional: { field: 'anyone' | 'friends' | 'orbit' | 'private' } for the fields whose choice changes (default for every field: private).
    'profile.set': function (a) { return window.keoProfile.set(a.payload, a.who); },
    // The identity's own badge row (keo-badges.js): the whole list is read and written at once, checked as a whole, sealed on this device. Signed in only.
    'badges.get': function () { return window.keoBadges.get(); },
    'badges.set': function (a) { return window.keoBadges.set(a.badges); },
    // The postcard Studio (keo-studio.js): the card being made, the person's own photos and stickers, and the stamps they have, sealed on this device. Nothing is sent. Signed in only.
    'studio.open': function () { return window.keoStudio.open(); },
    // Only the ids of the stamps the person has, for the homestar's Gallery; none of the card, photos or stickers. Signed in only.
    'studio.stamps': function () { return window.keoStudio.stamps().then(function (ids) { return { stamps: ids }; }); },
    'studio.save': function (a) { return window.keoStudio.save(a.draft); },
    'studio.add': function (a) { return window.keoStudio.add(a.role, a.bytes); },
    'studio.remove': function (a) { return window.keoStudio.remove(a.id); },
    // Which part of the postcards page is open, so that a refresh comes back to it. Only the postcards page may say it.
    'studio.here': function (a) {
      if (!startup || startup.kind !== 'postcards') return Promise.reject(new Error('That can only be said from the postcards page.'));
      startup.view = a.view === 'stamps' ? 'stamps' : 'studio';
      return window.keoIdentity.setPlace(placeOf(startup));
    },
    // Claiming a name on a keo-server host (keo-hostclient.js). The world can only ASK: this page puts the question to the person, worded from
    // what it checked itself (the name and the host as the rules of a host read them), and nothing is sent to the host until they click Claim.
    // The passkey prompt for a certificate that names that host follows. The world cannot choose the kind of certificate (no `via`), and it is
    // never given a key, a certificate or the host's answer beyond the public summary. Signed in only.
    'host.claim': function (a) {
      var hc = window.keoHostClient, name = hc.canonicalName(a.name), host = typeof a.host === 'string' ? a.host.trim().toLowerCase() : a.host;
      var bad = hc.nameError(name) || hc.hostError(host);
      if (bad) return Promise.reject(new Error(bad));
      // What the host says about taking new names is read first (a plain GET, no passkey): a closed host is said before any question; an approval host is said in it.
      return admissionOf(host, name + '@' + host).then(function (policy) {
        if (policy === 'closed') throw new Error(hc.closedText(host));
        return window.keoIdentity.current().then(function (s) {
          if (!s) throw new Error('Sign in first.');
          return window.keoConfirm.ask({
            title: 'Claim the webID ' + name + '@' + host + '?', did: s.did, label: s.label, yes: 'Claim', no: 'Cancel', safe: true,
            // The shell cannot tell a person's press from a world acting alone, so it says who asked and what to do when that was not the person.
            text: 'Your webputer asked for this. If you did not just press Claim, press Cancel. The host ' + host + ' is sent the public record of your identity and a signed request for the webID ' + name + '@' + host + ', and your passkey is asked once (twice if your identity has quantum-safe keys) to vouch for this device to that host. The host may refuse it. Nothing else is sent.' + (policy === 'approval' ? APPROVAL_NOTE : '')
          });
        });
      }).then(function (yes) {
        if (!yes) throw new Error('Not claimed: it was not confirmed.');
        return hc.claim({ name: name, host: host });
      }).then(function (r) {
        // A host that decides by approval holds the request and has given nothing yet: said as it is, never as a webID the person now holds.
        if (r && r.pending) { var e = new Error(hc.pendingText(r.address, host)); e.name = 'HostPending'; throw e; }
        return r;
      });
    },
    // LEAVING a name (keo-hostclient.js release; the op and the function keep their older name, "release", until the `moved` ending is built and they
    // are renamed together): the same rule as a claim, the person is asked first and the world cannot do it alone. The question names the address
    // as this page parsed it, so a world cannot word it to mean something else. Signed in only.
    'host.release': function (a) {
      var hc = window.keoHostClient, address = typeof a.address === 'string' ? a.address.trim().toLowerCase() : '';
      var at = address.indexOf('@'), bad = at < 1 || hc.nameError(address.slice(0, at)) || hc.hostError(address.slice(at + 1));
      if (bad) return Promise.reject(new Error('That is not a webID (name@host).'));
      return Promise.all([window.keoIdentity.current(), hc.records().catch(function () { return null; })]).then(function (both) {
        var s = both[0];
        if (!s) throw new Error('Sign in first.');
        // no question about a name this device holds no record of (release says the same in words)
        if (both[1] && !both[1].some(function (x) { return x.address === address; })) throw new Error('This device holds no record of ' + address + '.');
        return window.keoConfirm.ask({
          title: 'Leave the webID ' + address + '?', did: s.did, label: s.label, yes: 'Leave', no: 'Cancel',
          text: 'Your webputer asked for this. If you did not just press Leave, press Cancel. The host ' + address.slice(at + 1) + ' is told, with a signed request, that you leave the webID ' + address + ', and your passkey is asked once (twice if your identity has quantum-safe keys) to vouch for this device to that host. The name is then gone for good: it stops working, nobody else is ever given it, and only you may take it again.'
        });
      }).then(function (yes) {
        if (!yes) throw new Error('Not left: it was not confirmed.');
        return hc.release({ address: address });
      });
    },
    // MOVING a name to another host (keo-hostclient.js move): ONE question that names both addresses as this page parsed them, because the move
    // claims the name on the new host and then leaves the old one with a pointer, and the person must see both before either happens. Up to two
    // passkey prompts follow (one for each host). Signed in only.
    'host.move': function (a) {
      var hc = window.keoHostClient, address = typeof a.address === 'string' ? a.address.trim().toLowerCase() : '';
      var at = address.indexOf('@'), oldName = address.slice(0, at), oldHost = address.slice(at + 1);
      var newHost = typeof a.host === 'string' ? a.host.trim().toLowerCase() : a.host;
      var newName = a.name !== undefined && a.name !== '' ? hc.canonicalName(a.name) : oldName;
      var bad = at < 1 || hc.nameError(oldName) || hc.hostError(oldHost) ? 'That is not a webID (name@host).' : (hc.nameError(newName) || hc.hostError(newHost));
      if (!bad && newHost === oldHost) bad = 'That is the same host. A name moves to another host.';
      if (bad) return Promise.reject(new Error(bad));
      var to = newName + '@' + newHost;
      return Promise.all([window.keoIdentity.current(), hc.records().catch(function () { return null; }), admissionOf(newHost, to)]).then(function (both) {
        var s = both[0], policy = both[2];
        if (!s) throw new Error('Sign in first.');
        if (both[1] && !both[1].some(function (x) { return x.address === address; })) throw new Error('This device holds no record of ' + address + '.');
        if (policy === 'closed') throw new Error(hc.closedText(newHost));
        return window.keoConfirm.ask({
          title: 'Move the webID ' + address + ' to ' + to + '?', did: s.did, label: s.label, yes: 'Move', no: 'Cancel',
          text: 'Your webputer asked for this. If you did not just press Move, press Cancel. The host ' + newHost + ' is sent the public record of your identity and a signed request for the webID ' + to + ', and then the host ' + oldHost + ' is told, with a signed request, that ' + address + ' moved to ' + to + '. Your passkey is asked up to twice, once for each host (up to four times if your identity has quantum-safe keys). After the move ' + address + ' stops working and points to ' + to + '; nobody else is ever given it, and only you may take it again. Either host may refuse. If the second one does, you hold both webIDs until you try again.' +
            (policy === 'approval' ? ' The host ' + newHost + ' asks the hosts who run it before it gives out a name: if they have not said yes yet, your request waits and nothing changes for ' + address + '.' : '')
        });
      }).then(function (yes) {
        if (!yes) throw new Error('Not moved: it was not confirmed.');
        return hc.move({ address: address, name: newName, host: newHost });
      });
    },
    // FORGETTING A HOST (keo-hostclient.js forget): the device lets go of the key it pinned for a host and of its records of the names held there, so that
    // a host that was reset, and so shows a new key, can be used again. A pin is what stops a host being swapped for another, so this is asked as a
    // question that says what it means, and the world cannot do it alone. The question names the host as this page parsed it and is asked only when
    // this device holds something for that host. Nothing is sent to the host and no passkey is asked. Signed in only.
    'host.forget': function (a) {
      var hc = window.keoHostClient, host = typeof (a && a.host) === 'string' ? a.host.trim().toLowerCase() : '';
      var bad = hc.hostError(host);
      if (bad) return Promise.reject(new Error(bad));
      return Promise.all([window.keoIdentity.current(), hc.holdsFor({ host: host })]).then(function (both) {
        var s = both[0], held = both[1];
        if (!s) throw new Error('Sign in first.');
        if (!held.key && !held.names) throw new Error('This device holds nothing for ' + host + ': no pinned key and no webID there.');
        var what = (held.key ? 'the key it pinned for ' + host : '') + (held.key && held.names ? ' and ' : '') +
          (held.names ? 'its record' + (held.names === 1 ? '' : 's') + ' of ' + held.names + ' webID' + (held.names === 1 ? '' : 's') + ' held there' : '');
        return window.keoConfirm.ask({
          title: 'Forget what this device keeps for ' + host + '?', did: s.did, label: s.label, yes: 'Forget', no: 'Cancel',
          text: 'Your webputer asked for this. If you did not just press Forget, press Cancel. This device will forget ' + what + '. The next key that ' + host +
            ' shows will be believed as its own. Do this only when you know that the host was reset or lost its key: otherwise somebody else may be answering in its place. ' +
            'Nothing is sent to the host and your passkey is not asked. A webID you hold there stays with the host.'
        });
      }).then(function (yes) {
        if (!yes) throw new Error('Not forgotten: it was not confirmed.');
        return hc.forget({ host: host });
      });
    },
    // PUBLISHING the person's page to a host that holds their name (keo-hostclient.js publishPlan and publish; keo-server lib/publish.js). The plan is made HERE, from what this
    // device keeps and what the host says it holds now, and the question is worded from it; "Publish" sends exactly that plan. The world is told words and counts only: how
    // many items, how many are not sent, how many bytes went in pieces, whether a second read of the host showed the page. Signed in only.
    'host.publish': function (a) {
      var hc = window.keoHostClient, address = typeof (a && a.address) === 'string' ? a.address.trim().toLowerCase() : '';
      var at = address.indexOf('@'), bad = at < 1 || hc.nameError(address.slice(0, at)) || hc.hostError(address.slice(at + 1));
      if (bad) return Promise.reject(new Error('That is not a webID (name@host).'));
      return Promise.all([window.keoIdentity.current(), hc.publishPlan({ address: address })]).then(function (both) {
        var s = both[0], plan = both[1];
        if (!s) throw new Error('Sign in first.');
        return window.keoConfirm.ask({ title: 'Publish your page at ' + address + '?', did: s.did, label: s.label, yes: 'Publish', no: 'Cancel', safe: true, text: publishWords(plan) }).then(function (yes) {
          if (!yes) throw new Error('Not published: it was not confirmed.');
          return hc.publish({ plan: plan });
        });
      });
    },
    // What this device keeps about the page published at each name it holds (keo-hostclient.js `published`): the version of the last page it sent there, whether the host said
    // it went live, when, whether a second read showed it, and the progress of a send going on now. No network, no question, no passkey; numbers, times and words only. It says
    // what THIS DEVICE sent, not what the host serves now. Signed in only.
    'host.published': function () { return window.keoHostClient.published(); },
    // The names this identity holds on hosts, as the hosts last said (public data: no key, no log). Signed in only.
    'host.records': function () { return window.keoHostClient.records(); },
    // How a host takes in new names (open, approval or closed): one plain GET of its public page, no question, no passkey, nothing kept; the host's own word,
    // read strictly. Signed in only. The host applies its rule itself when a claim arrives.
    'host.registration': function (a) { return window.keoHostClient.registration({ host: a && a.host }); },
    // The hosts this device already knows of, for a screen to offer when a person is to pick one: where they hold a name and where they have a constellation.
    // Names only; no network. A person may type any other host: nobody needs a name on a host to run it. Signed in only.
    'host.known': function () {
      return window.keoHostClient.records().then(function (names) {
        return window.keoCxList.list().then(function (groups) { return groups; }, function () { return []; }).then(function (groups) {
          var seen = {};
          names.forEach(function (n) { seen[n.host] = true; });
          groups.forEach(function (g) { if (g && typeof g.host === 'string') seen[g.host] = true; });
          return Object.keys(seen).filter(function (h) { return window.keoHostClient.hostError(h) === null; }).sort();
        });
      });
    },
    // The Constellations screen (keo-cxview.js). The world is handed addresses, states and sentences ONLY: never a key, a key change, a copy or the
    // secret. Signed in only. `cx.list` and `cx.notice` read nothing that asks for a passkey; the status is worked out without the account secret.
    'cx.list': function () { return window.keoCxView.survey(0); },
    // What is known now, with no read of any host (the last status, and a background read when it is old): safe for a menu to ask as often as it likes.
    'cx.notice': function () { return window.keoCxView.notice(); },
    // Putting a constellation on the list. The question names the address as THIS page parsed it, because the host is sent requests for it from then on.
    // Adding one does not make the person a member of it.
    'cx.add': function (a) {
      var v = window.keoCxView, p = v.parse(a && a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        return window.keoConfirm.ask({
          title: 'Add the constellation ' + p.address + '?', did: s.did, label: s.label, yes: 'Add', no: 'Cancel', safe: true,
          text: 'Your webputer asked for this. If you did not just press Add, press Cancel. When you sign in, and when you open the Constellations window, keo reads the public log of the constellation ' + p.name +
            ' from the host ' + p.host + ', and asks it for the copy of the group\'s key made for you if there is one. That host sees this device\'s network address, and which identity asks for a copy. keo remembers the host\'s key the first time it sees it. Adding a constellation does not make you a member of it.'
        });
      }).then(function (yes) {
        if (!yes) throw new Error('Not added: it was not confirmed.');
        return v.add(p.address);
      });
    },
    // Looking one up before joining it: what the host says about it (people, who may join, private or not). One plain GET of a public page, nothing signed, kept
    // or changed, so there is no question; the host sees this device's network address, as it does for every read. The answer is the host's word, not checked.
    'cx.lookup': function (a) {
      var p = window.keoCxView.parse(a && a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoHostClient.lookup({ host: p.host, name: p.name });
    },
    // Searching a host's listing by a part of a name, to find a constellation to join: the same kind of read as cx.lookup (one plain GET of a public page, no
    // question, nothing signed, kept or changed; the host sees this device's network address). The answer is the host's word and is read strictly.
    'cx.search': function (a) {
      a = a || {};
      return window.keoHostClient.search({ host: a.host, q: a.q, after: a.after });
    },
    // Whether a constellation is in its host's list, and putting it there or taking it out (the owner's choice: nothing is listed unless its owner says so).
    //   { address }            -> { address, listed }   one plain GET of the host's public summary; nothing asked of the person, nothing kept
    //   { address, listed }    -> { address, listed }   the shell's own question first, then a signed request to the host; refused in words BEFORE the question unless
    //                                                  the person is an owner of it (the host says no too); the passkey is asked at most once for the host
    'cx.listing': function (a) {
      var v = window.keoCxView, hc = window.keoHostClient, p = v.parse(a && a.address), on = a && a.listed;
      if (!p.ok) return Promise.reject(new Error(p.error));
      if (on === undefined || on === null) return hc.listed({ host: p.host, name: p.name }).then(function (l) { return { address: p.address, listed: l }; });
      if (on !== true && on !== false) return Promise.reject(new Error('Say whether to list it or take it off the list.'));
      return v.survey(0).then(function (view) {
        var row = (view.rows || []).filter(function (r) { return r.address === p.address; })[0];
        if (!row) throw new Error(p.address + ' is not on your list.');
        if (row.role !== 'owner') throw new Error('Only the owner of a constellation can list it or take it off the list.');
        return window.keoIdentity.current().then(function (s) {
          if (!s) throw new Error('Sign in first.');
          return window.keoConfirm.ask({
            title: (on ? 'List ' : 'Take ') + p.address + (on ? ' on its host?' : ' off the list of its host?'), did: s.did, label: s.label, yes: on ? 'List it' : 'Take it off', no: 'Cancel', safe: true,
            text: 'Your webputer asked for this. If you did not just press the button, press Cancel. keo sends the host ' + p.host + ' a signed request that ' +
              (on ? 'puts the constellation ' + p.name + ' in the list of the host. Anyone who searches the list of that host can then see its name, how many people are in it, who may join and whether it is private, and can find its address. You can take it off the list again. '
                : 'takes the constellation ' + p.name + ' off the list of the host. People who already know its address can still reach it. ') +
              'Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
          });
        });
      }).then(function (yes) {
        if (!yes) throw new Error('Not done: it was not confirmed.');
        return hc.setListing({ host: p.host, name: p.name, listed: on });
      });
    },
    // Taking one off the list: nothing is sent anywhere and the keys already held stay on this device, so there is no question.
    'cx.remove': function (a) { return window.keoCxView.remove(a && a.address); },
    // Opening the keys that wait for the person's passkey. The question comes first (it is also the click the passkey prompt needs); the passkey is
    // asked ONCE; the answer is what was opened and the screen as that run found it. The world never sees a key.
    'cx.approve': function () { return cxApprove(false); },
    // WRITING to a constellation (keo-cxwrite.js). Each op puts the shell's own question first, built from what THIS page parsed and not from text the world sent,
    // and the passkey (if the session holds no certificate for the host yet) is asked only after a "yes". The world is handed addresses, counts and sentences only.
    'cx.create': function (a) {
      var hc = window.keoHostClient, name = String(a && a.name != null ? a.name : '').trim().toLowerCase(), host = String(a && a.host != null ? a.host : '').trim().toLowerCase();
      var why = hc.nameError(name) || hc.hostError(host);
      if (!why && (!a || (a.join !== 'open' && a.join !== 'invite'))) why = 'Say whether anyone may join or only the people you add.';
      var sealed = !!a && a.sealed === true, history = !!a && a.history === true;
      if (!why && history && !sealed) why = 'Only a private constellation can let new people read what came before.';
      if (why) return Promise.reject(new Error(why));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        // no name on any host: said BEFORE the question and before any passkey
        return needHostName().then(function () {
          // a private constellation needs the person's own mail key: said BEFORE the question, so nobody says yes to something that cannot be done
          return sealed ? window.keoCxWrite.sealProblem() : null;
        }).then(function (problem) {
          if (problem) throw new Error(problem);
          return window.keoConfirm.ask({
            title: 'Make the constellation ' + host + '/c/' + name + '?', did: s.did, label: s.label, yes: 'Make', no: 'Cancel', safe: true,
            text: 'Your webputer asked for this. If you did not just press Make, press Cancel. keo sends the host ' + host + ' a signed request that starts the constellation ' + name + ', with you as its owner. ' +
              (a.join === 'open' ? 'Anyone who has its address may join. ' : 'Only the people you add may join. ') +
              (sealed ? 'It is private: what is posted is sealed with a key that only its members hold, and keo makes the first key for you now; people who join later ' + (history ? 'can' : 'cannot') + ' read what was posted before they came. '
                : 'It is not private: nothing in it is sealed. ') +
              'The host is sent your public identity record and sees this device\'s network address. Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
          });
        });
      }).then(function (yes) {
        if (!yes) throw new Error('Not made: it was not confirmed.');
        return window.keoCxWrite.create({ name: name, host: host, join: a.join, sealed: sealed, history: history }).then(function (r) {
          return { address: r.address, sealed: r.sealed, keyed: r.keyed, problem: r.problem };      // the constellation's id stays here
        });
      });
    },
    'cx.join': function (a) {
      var p = window.keoCxView.parse(a && a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        return needHostName().then(function () { return s; });
      }).then(function (s) {
        return window.keoConfirm.ask({
          title: 'Join the constellation ' + p.address + '?', did: s.did, label: s.label, yes: 'Join', no: 'Cancel', safe: true,
          text: 'Your webputer asked for this. If you did not just press Join, press Cancel. keo sends the host ' + p.host + ' a signed request that makes you a member of the constellation ' + p.name + ', as yourself. ' +
            'Everyone in it can see that you are a member. If it is private, you can read what is posted only after an owner or an admin gives you its key. ' +
            'The host is sent your public identity record and sees this device\'s network address. Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
        });
      }).then(function (yes) {
        if (!yes) throw new Error('Not joined: it was not confirmed.');
        // what was read of the log is old once the person is a member (a lounge open on it asks again to learn that): the next read must see the log as it is
        return window.keoCxWrite.join({ address: p.address }).then(function (r) { if (window.keoCxFeed) window.keoCxFeed.forget(); return { address: r.address, sealed: r.sealed, already: r.already, problem: r.problem }; });
      });
    },
    'cx.invite': function (a) {
      var p = window.keoCxView.parse(a && a.address), did = a && a.did;
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoContacts.ensure().then(function () {
        var f = typeof did === 'string' && window.keoContacts.isAdded(did) ? window.keoContacts.get(did) : null;
        if (!f) throw new Error('Only a friend you have added can be added to a constellation from here.');
        return window.keoIdentity.current().then(function (s) {
          if (!s) throw new Error('Sign in first.');
          var who = f.name || 'this friend';
          return window.keoConfirm.ask({
            title: 'Add ' + who + ' to ' + p.address + '?', did: s.did, label: s.label, yes: 'Add', no: 'Cancel', safe: true,
            text: 'Your webputer asked for this. If you did not just press Add, press Cancel. keo sends the host ' + p.host + ' a signed request that adds ' + who + ' to the constellation ' + p.name + ' as a member. ' +
              'They are in at once. If it is private, they can read only after you (or another owner or admin) give out the key, which is one more step here. ' +
              'Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
          });
        }).then(function (yes) {
          if (!yes) throw new Error('Not added: it was not confirmed.');
          return window.keoCxWrite.invite({ address: p.address, did: did }).then(function (r) { return { address: r.address, name: r.name, sealed: r.sealed }; });
        });
      });
    },
    'cx.keychange': function (a) { return cxKeychange(a, false); },
    // PEOPLE WHO LEFT THE CONSTELLATION A PRIVATE CLUSTER BELONGS TO (keo-cxleft.js, keo-cxwrite.js dropLeft). They stay on the cluster's list and keep its key until an owner or an
    // admin of the CLUSTER takes them off and makes the key again. The shell reads the logs itself (plain GETs, no passkey, at most every five minutes) and the world is handed
    // clusters and counts, never a person.
    //   cx.left         -> { clusters: [{ address, id, count, parent, more }], checkedAt }
    //   cx.left.dismiss { address, id } -> { dismissed }        hides that set of people for this session; nothing is sent
    //   cx.left.renew   { address } -> { address, removed, keyed, problem }    ONE question, then the removals and the new key
    'cx.left': function () { return window.keoCxLeft.current(); },
    'cx.left.dismiss': function (a) { return window.keoCxLeft.dismiss({ address: a && a.address, id: a && a.id }); },
    'cx.left.renew': function (a) {
      var p = window.keoCxView.parse(a && a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        var done = function () { if (window.keoCxFeed) window.keoCxFeed.forget(); if (window.keoCxLeft) window.keoCxLeft.forget(); };
        return window.keoCxWrite.dropLeft({
          address: p.address,
          confirm: function (w) {
            var n = w.count, who = w.named.filter(function (x) { return x; }), unnamed = n - who.length, people = [];
            if (who.length) people.push(who.slice(0, 4).join(', ') + (who.length > 4 ? ' and ' + (who.length - 4) + ' more' : ''));
            if (unnamed) people.push((unnamed === 1 ? (who.length ? 'one other person' : 'one person') : unnamed + (who.length ? ' other people' : ' people')) + ' with no name on ' + p.host);
            return window.keoConfirm.ask({
              title: 'Take ' + (n === 1 ? '1 person' : n + ' people') + ' off ' + p.address + ' and make its key again?', did: s.did, label: s.label, yes: 'Renew key', no: 'Cancel', safe: true,
              text: 'Your webputer asked for this. If you did not just press Renew key, press Cancel. ' + (n === 1 ? 'This person has' : 'These people have') + ' left ' + w.parent + ', which ' + p.name + ' belongs to: ' + people.join(' and ') + '. ' +
                (w.owners ? (w.owners === 1 ? 'One of them is an owner of ' : w.owners + ' of them are owners of ') + p.name + '; you are an owner too, so you may take ' + (w.owners === 1 ? 'that one' : 'them') + ' off. ' : '') +
                'They are still on the list of ' + p.name + ' and still hold its key, so they could read what is posted there from now on. keo sends the host ' + p.host + ' a signed request for each of them that takes them off the list, then makes a new key for ' +
                (w.stays === 1 ? '1 person who stays' : w.stays + ' people who stay') + ', sealed to each one\'s own mail key so the host never holds it. Nobody can post in ' + p.name + ' until that is done. ' +
                (w.more ? w.more + ' more left ' + w.parent + ' and are not taken off now: this does at most 50 at a time, and the next look finds the rest. ' : '') +
                (w.blocked ? w.blocked + ' admin' + (w.blocked === 1 ? '' : 's') + ' who left can be taken off only by the owner. ' : '') +
                'Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
            });
          }
        // a No or a refusal before anything was sent changes nothing, so what the page has read stays (the box the world draws must not vanish and come back); an act that
        // sent something, or stopped half way (`touched`), makes the next ask read again
        }).then(function (r) { done(); return r; }, function (e) { if (e && e.touched) done(); throw e; });
      });
    },
    // OWNERS (keo-cxwrite.js makeOwner and takeOver; the rules are keo-server lib/clog.js `owner-add`). Each asks ONE question, then sends one signed `owner-add` event. The world names
    // the person by their identity (it gets one only as an author on a card); nothing about a key changes and nothing is handed back that holds an identity.
    //   cx.owner     { address, did } -> { address, name }    an owner makes somebody who is in an owner too
    //   cx.takeover  { address }      -> { address }          an admin of a cluster whose every owner left its parent makes HERSELF an owner
    'cx.owner': function (a) {
      var p = window.keoCxView.parse(a && a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        var done = function () { if (window.keoCxFeed) window.keoCxFeed.forget(); if (window.keoCxLeft) window.keoCxLeft.forget(); };
        return window.keoCxWrite.makeOwner({
          address: p.address, did: a.did,
          confirm: function (w) {
            var who = w.name || 'this person';
            return window.keoConfirm.ask({
              // the words say "co-owner" (the screens say it for every owner once there are two or more); the host's role is still `owner`, and the refusals of keo-cxwrite.js keep that word
              title: 'Make ' + who + ' a co-owner of ' + p.address + '?', did: s.did, label: s.label, yes: 'Make co-owner', no: 'Cancel', safe: true,
              text: 'Your webputer asked for this. If you did not just press Make co-owner, press Cancel. keo sends the host ' + p.host + ' a signed request that makes ' + who + ' a co-owner of ' + p.name +
                ' as well as you (it has ' + (w.owners === 1 ? '1 owner' : w.owners + ' owners') + ' now). An owner can add and take off members and admins, change the settings, ' + (w.parent ? 'and give out the key of a private cluster, and can take another owner off once that owner has left ' + w.parent + '. ' : 'and give out the key of a private constellation. ') +
                'A co-owner cannot be made an ordinary member again from here. Nothing about the key changes: ' + who + ' holds what they hold already. Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
            });
          }
        }).then(function (r) { done(); return { address: r.address, name: r.name }; }, function (e) { throw e; });
      });
    },
    'cx.takeover': function (a) {
      var p = window.keoCxView.parse(a && a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        var done = function () { if (window.keoCxFeed) window.keoCxFeed.forget(); if (window.keoCxLeft) window.keoCxLeft.forget(); };
        return window.keoCxWrite.takeOver({
          address: p.address,
          confirm: function (w) {
            return window.keoConfirm.ask({
              title: 'Make yourself an owner of ' + p.address + '?', did: s.did, label: s.label, yes: 'Take over', no: 'Cancel', safe: true,
              text: 'Your webputer asked for this. If you did not just press Take over, press Cancel. ' + (w.owners === 1 ? 'The owner of ' : 'Every owner of ') + p.name + ' has left ' + w.parent + ', so nobody who owns it can act in it. ' +
                'keo sends the host ' + p.host + ' a signed request that makes you, an admin of ' + p.name + ', an owner of it. You can then take the ' + (w.owners === 1 ? 'owner who left' : 'owners who left') + ' off its list' +
                (w.sealed ? ' and make its key again, so what they hold opens nothing new' : '') + '. Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
            });
          }
        }).then(function (r) { done(); return { address: r.address }; }, function (e) {
          // A refusal is made from a FRESH read of the host, so when the members column offered Take over from an older reading (an owner came back, say) what this page remembers of the
          // constellation is out of date: it is dropped and the window's next read shows what is true now. A "No" changes nothing and keeps it.
          if (!(e && /^Not done:/.test(String(e.message || '')))) done();
          throw e;
        });
      });
    },
    // READING a private constellation's postcards (keo-cxfeed.js): the log is read from its host with plain GETs (no question, no passkey), the posts are opened
    // with the group keys THIS device already holds, and the world is handed envelopes for drawing, reply counts and sentences. Never a key, a sealed body or the
    // constellation's id. Only a constellation on the person's list is read. `limit` and `cursor` are the world's to give; everything else is read here.
    //   cx.feed    { address, limit?, cursor? } -> { address, postcards: [{ objId, replies, envelope }], cursor, text }   (posts that answer nothing readable, newest first)
    //   cx.card    { address, id }               -> { address, postcard: { objId, replies, envelope } }
    //   cx.replies { address, id, limit?, cursor? } -> { address, postcards, cursor, text }                              (the direct replies, oldest first)
    'cx.feed': function (a) { a = a || {}; return window.keoCxFeed.feed({ address: a.address, limit: a.limit, cursor: a.cursor }); },
    'cx.card': function (a) { a = a || {}; return window.keoCxFeed.card({ address: a.address, id: a.id }); },
    'cx.replies': function (a) { a = a || {}; return window.keoCxFeed.replies({ address: a.address, id: a.id, limit: a.limit, cursor: a.cursor }); },
    // A postcard in a constellation (keo-cxwrite.js post). The world sends { address, card } and never holds a key: the card is checked here (keo-cxpost.js),
    // everything that can be refused is refused in words BEFORE the question, the question names what THIS page checked (the address as parsed, the card's own title
    // and first words), and the card is sealed under the group key held on this device only after a "yes" (a constellation that is not private has no key: its card goes in
    // the clear, and the question says so). The answer is the address, the post's id and its number.
    'cx.post': function (a) {
      var p = window.keoCxView.parse(a && a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        // what was read of the log is old once something is posted (whether the host took it or not): the next read must see the log as it is
        var done = function () { if (window.keoCxFeed) window.keoCxFeed.forget(); };
        return window.keoCxWrite.post({
          address: p.address, card: a.card,
          confirm: function (w) {
            return window.keoConfirm.ask({
              title: 'Post to ' + p.address + '?', did: s.did, label: s.label, yes: 'Post', no: 'Cancel', safe: true,
              text: 'Your webputer asked for this. If you did not just press Post, press Cancel. ' + (w.public
                ? p.name + ' is a public constellation, so this card is NOT sealed: it goes to the host ' + p.host + ' as it is, anybody who can reach that host can read it, and it cannot be taken back. '
                : 'keo seals this card with the key only the members of ' + p.name + ' hold and sends it to the host ' + p.host + '. ') +
                (w.title ? 'Its title is "' + w.title + '". ' : '') + 'It begins: "' + w.excerpt + '". ' + (w.reply ? 'It answers an earlier post. ' : '') +
                (w.place ? 'It names a location: the square ' + w.place + ', about 5 km across. It is sealed with the card, so only the members of ' + p.name + ' can see it, and it stays with the card once posted. ' : '') +
                (w.public ? 'The host and everyone else will see that you posted, when, and what it says. ' : 'The host sees that you posted, when, and how long it is, and not what it says. ') +
                'Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
            });
          }
        }).then(function (r) { done(); return r; }, function (e) { done(); throw e; });
      });
    },
    // A REACTION (keo-cxwrite.js react): a star or a goose on a post, or taking it back. The world sends { address, post (an id it was given in a card's row), what, on }; the answer is
    // { address, id, seq, what, on }. Everything that can be refused is refused in words first; the shell's question is put once for the constellation and the session (see
    // reactGranted), and after a "yes" the next reactions there go straight through. No key, id of a constellation or identity reaches the world.
    //   cx.react { address, post, what: 'star' | 'goose', on: true | false } -> { address, id, seq, what, on }
    'cx.react': function (a) {
      a = a || {};
      var p = window.keoCxView.parse(a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        var done = function () { if (window.keoCxFeed) window.keoCxFeed.forget(); };
        var gk = reactKey(s.did, p.address);
        return window.keoCxWrite.react({
          address: p.address, post: a.post, what: a.what, on: a.on,
          confirm: function () {
            if (reactGranted[gk] === true) return Promise.resolve(true);
            return window.keoConfirm.ask({
              title: 'Let this world react in ' + p.address + '?', did: s.did, label: s.label, yes: 'Allow reactions', no: 'Cancel', safe: true,
              text: 'Your webputer asked for this. If you did not just press a star or a goose, press Cancel. If you allow it, each time you press one of them on a post in ' + p.name +
                ', keo seals a small note with the key only the members of ' + p.name + ' hold and sends it to the host ' + p.host + ', and pressing it again takes the reaction back. ' +
                'The other members will see that you reacted and to which post; the host sees only that you posted, when, and how long it is. You will not be asked again for ' + p.name + ' until you sign out. ' +
                'Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
            }).then(function (yes) { if (yes === true) reactGranted[gk] = true; return yes; });
          }
        }).then(function (r) { done(); return r; }, function (e) { done(); throw e; });
      });
    },
    // A ROOM'S CHAT, read flat (keo-cxfeed.js chatPage): every readable post in the room, replies too, oldest first, the newest `limit` (at most 100) of those before `cursor`. The room window
    // draws its message list from this; a lounge draws from cx.feed. Same reading rules as cx.feed (a private constellation only when it is on the person's list; plain GETs; keys already held).
    //   cx.chat { address, limit?, cursor? } -> { address, postcards: [{ objId, replies, reactions, mine, envelope }], cursor, text, space }
    'cx.chat': function (a) { a = a || {}; return window.keoCxFeed.chat({ address: a.address, limit: a.limit, cursor: a.cursor }); },
    // WHO IS IN a constellation or a room (keo-cxfeed.js members), for the members column of a room window: the log's own list of people, owners first, each with their role, whether
    // they are the person at the screen, and the name@host their host gave them when that checked out. The DIDs ARE handed out here (they are public in the log and on every post; the
    // window draws a person without a name by a short form of it); no key, id of a constellation or sealed body is. Plain GETs, no question, no passkey; same reading rules as cx.chat.
    // For an owner or an admin of a CLUSTER the answer also carries `parent` (the name of the constellation it belongs to), `out: true` on each person who has left that constellation and
    // `takeover` (whether the person, an admin, may make herself an owner now: every owner has left it); it is read from the parent's log too, and is left out when that cannot be read.
    //   cx.members { address } -> { address, people: [{ did, role: 'owner' | 'admin' | 'member', you, name?, out? }], total, parent?, takeover? }
    'cx.members': function (a) { a = a || {}; return window.keoCxFeed.members({ address: a.address }); },
    // A LINE OF CHAT (keo-cxwrite.js speak). The world sends { address, text, replyTo? }: WORDS, never a card (the shell makes a sealed chat line of them, so a world that was let through
    // once can send nothing but chat lines). A line is sent ONLY in a private constellation, sealed; one that is not private is refused in words and no question is put, because its log
    // is readable by anybody who can reach the host. Everything that can be refused is refused in words first, with at most 30 lines a minute and 1,000 a day in one room (keo-cxwrite.js, said in
    // its words). The shell's question is put ONCE for a room and a sign-in (see sayGranted, the same idea as reactGranted: a line of chat is cheap and a question on every line would make a
    // chat unusable), and after a "yes" the next lines in that room go straight through until sign-out. The answer is { address, id, seq }; no key, id of a constellation or identity.
    //   cx.say { address, text, replyTo? } -> { address, id, seq }
    'cx.say': function (a) {
      a = a || {};
      var p = window.keoCxView.parse(a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        var done = function () { if (window.keoCxFeed) window.keoCxFeed.forget(); };
        var gk = reactKey(s.did, p.address);
        return window.keoCxWrite.speak({
          address: p.address, text: a.text, replyTo: a.replyTo,
          confirm: function (w) {
            if (sayGranted[gk] === true) return Promise.resolve(true);
            return window.keoConfirm.ask({
              title: 'Let this world send messages in ' + p.address + '?', did: s.did, label: s.label, yes: 'Allow messages', no: 'Cancel', safe: true,
              text: 'Your webputer asked for this. If you did not just press Enter in a message box, press Cancel. If you allow it, each message you send in ' + p.name + ' from this window goes out at once, ' +
                'and you are not asked again for ' + p.name + ' until you sign out. ' +
                'keo seals each message with the key only the members of ' + p.name + ' hold and sends it to the host ' + p.host + '. ' +
                'This first message begins: "' + w.excerpt + '". ' + (w.reply ? 'It answers an earlier message. ' : '') +
                'The other members will see what you wrote and when; the host sees that you posted, when, and how long it is, and not what it says. ' +
                'At most 30 messages a minute can go from this device. Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
            }).then(function (yes) { if (yes === true) sayGranted[gk] = true; return yes; });
          }
        }).then(function (r) { done(); return r; }, function (e) { done(); throw e; });
      });
    },
    // ROOMS (keo-cxroom.js, keo-cxwrite.js makeRoom and roomSet). Each op follows `cx.post`: the world sends settings and never holds a key, everything that can be
    // refused is refused in words BEFORE the question (the checks that need the log are made inside the act, and only then is the question put), the question says
    // what THIS page checked (the address as parsed, the settings as it will send them) and the key is read only after a "yes". The answers are addresses, ids and
    // sentences.
    //   cx.makeroom { parent, name, join: 'open' | 'invite', sealed?, history?, voice?, video?, ephemeral? } -> { address, parent, sealed, keyed, problem }
    //   cx.roomset  { address, voice?, video?, ephemeral?, join?, look?: { title?, activity?, pinned? } }     -> { address, id, seq }   (ALL settings stated each time)
    'cx.makeroom': function (a) {
      var hc = window.keoHostClient, v = window.keoCxView, pp = v.parse(a && a.parent);
      if (!pp.ok) return Promise.reject(new Error(pp.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        // a room is a constellation: the same gate as making one (a name on some host), said before the question and before any passkey
        return needHostName().then(function () {
          var done = function () { if (window.keoCxFeed) window.keoCxFeed.forget(); };
          return window.keoCxWrite.makeRoom({
            parent: pp.address, name: a.name, join: a.join, sealed: a.sealed, history: a.history, voice: a.voice, video: a.video, ephemeral: a.ephemeral,
            confirm: function (w) {
              var media = w.voice ? (w.video ? 'voice and video' : 'voice') : null;
              return window.keoConfirm.ask({
                title: 'Make the room ' + w.address + ' in ' + w.parent + '?', did: s.did, label: s.label, yes: 'Make', no: 'Cancel', safe: true,
                text: 'Your webputer asked for this. If you did not just press Make, press Cancel. keo sends the host ' + pp.host + ' a signed request that starts the room ' +
                  w.address.split('/c/')[1] + ' inside the constellation ' + pp.name + ', with you as its owner. Only people who are in ' + pp.name + ' can be added to it or join it. ' +
                  (w.join === 'open' ? 'Anyone in ' + pp.name + ' who has its address may join. ' : 'Only the people you add may join. ') +
                  (media ? 'It is marked as a room with ' + media + '. ' : 'It is marked as a room with no voice or video. ') +
                  (w.ephemeral ? 'Its chat is not kept: nothing can be posted to it. ' : '') +
                  (w.sealed ? 'It is private: what is posted is sealed with a key that only its members hold, and keo makes the first key for you now; people who join later ' + (w.history ? 'can' : 'cannot') + ' read what was posted before they came. '
                    : 'It is not private: nothing in it is sealed. ') +
                  'The host is sent your public identity record and sees this device\'s network address. Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
              });
            }
          }).then(function (r) { done(); return { address: r.address, parent: r.parent, sealed: r.sealed, keyed: r.keyed, problem: r.problem }; }, function (e) { done(); throw e; });
        });
      });
    },
    // READING a room (keo-cxfeed.js roomView): its settings and its look, opened with the key THIS device holds when the room is private. Plain GETs only, no question, no
    // passkey; never a key. A private room is read only when it is on the person's list, as for its posts.
    //   cx.room { address } -> { address, parent, join, sealed, voice, video, ephemeral, look, lookState: 'none' | 'open' | 'wait' | 'broken', why?, manage }
    'cx.room': function (a) { a = a || {}; return window.keoCxFeed.room({ address: a.address }); },
    // THE QUESTION BEFORE A CLUSTER'S ROOM WINDOW IS OPENED (from a cluster's row in the Constellations window). The world asks; the shell reads the cluster (plain GETs: cx.room and the
    // first line of cx.chat, which says whether the person is in it), refuses in words what cannot be opened (an address that is not a cluster, one that is private and not on the
    // person's list, nobody signed in) BEFORE any question, then asks, naming what the cluster is and has and saying that opening turns on no microphone or camera and writes nothing.
    // It is information first, not consent: opening only reads, and a call has its own panel when it is asked for. The answer is { address } after a "yes"; a "no" is a refusal in words.
    // A world that skips this question gets nothing by it (cx.room and cx.chat are open to it anyway): the question is for the person, not a lock.
    //   cx.roomopen { address } -> { address }
    'cx.roomopen': function (a) {
      a = a || {};
      var p = window.keoCxView.parse(a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        return Promise.all([window.keoCxFeed.room({ address: p.address }), window.keoCxFeed.chat({ address: p.address, limit: 1 })]).then(function (rs) {
          var room = rs[0], member = rs[1] && rs[1].space ? rs[1].space.member : undefined;
          return window.keoConfirm.ask({
            title: 'Open the cluster ' + p.address + '?', did: s.did, label: s.label, yes: 'Open it', no: 'Cancel', safe: true,
            text: window.keoCxViewLogic.roomOpenText({ name: p.name, host: p.host }, room, member)
          }).then(function (yes) {
            if (yes !== true) throw new Error('Not opened: it was not confirmed.');
            return { address: p.address };
          });
        });
      });
    },
    // THE ROOMS OF A CONSTELLATION (keo-hostclient.js rooms): a list for a person to choose from, read from the host. `mine` false or left out asks for the rooms anybody may see
    // (one plain GET: no question, no passkey); `mine: true` asks, in the person's name, for the ones THEY may see too (a signed request: the shell asks first, as for the
    // admin reads, only when no certificate for that host is held yet, and the passkey follows that). What a room really is comes from reading its own log (cx.room).
    //   cx.rooms { address, mine?, after?, limit? } -> { address, signed, entries: [{ address, name, members, join, sealed, history, voice, video, ephemeral, archived? }], next }
    //   (`archived: true` is on an entry only in a `mine` answer, for an archived room that the person manages)
    'cx.rooms': function (a) {
      a = a || {};
      var hc = window.keoHostClient, p = window.keoCxView.parse(a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      if (a.mine !== undefined && a.mine !== true && a.mine !== false) return Promise.reject(new Error('Say whether to ask for the rooms you may see or the ones anybody may.'));
      var mine = a.mine === true;
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        if (!mine || hc.holdsCertificate(p.host)) return true;
        return window.keoConfirm.ask({
          title: 'Look at the rooms of ' + p.address + '?', did: s.did, label: s.label, yes: 'Look', no: 'Cancel', safe: true,
          text: 'Your webputer asked for this. If you did not just ask for it yourself, choose Cancel. keo sends the host ' + p.host + ' a signed request that asks, in your name, which rooms of the constellation ' + p.name +
            ' you may see. The host learns which identity is asking, and answers with the rooms anybody may see, the private rooms you are in and the private ones of ' + p.name + ' that you could join. Nothing is changed. ' +
            'Your passkey is asked once (twice if your identity has quantum-safe keys) to vouch for this device to that host.'
        });
      }).then(function (yes) {
        if (!yes) throw new Error('Not done: it was not confirmed.');
        return hc.rooms({ host: p.host, name: p.name, after: a.after, limit: a.limit, signed: mine }).then(function (r) { return { address: r.address, signed: r.signed, entries: r.entries, next: r.next }; });
      });
    },
    //   cx.archive { address, archived: true | false } -> { address, archived, id, seq }   (the shell asks first; nothing is deleted, nothing is sealed)
    'cx.archive': function (a) {
      var p = window.keoCxView.parse(a && a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        var done = function () { if (window.keoCxFeed) window.keoCxFeed.forget(); };
        return window.keoCxWrite.archive({
          address: p.address, archived: a.archived,
          confirm: function (w) {
            return window.keoConfirm.ask({
              title: (w.archived ? 'Archive the room ' : 'Restore the room ') + p.address + '?', did: s.did, label: s.label, yes: w.archived ? 'Archive it' : 'Restore it', no: 'Cancel', safe: true,
              text: 'Your webputer asked for this. If you did not just press ' + (w.archived ? 'Archive it' : 'Restore it') + ', press Cancel. keo sends the host ' + p.host + ' a signed request that ' +
                (w.archived ? 'archives the room ' + p.name + ': it leaves the list of rooms of ' + w.parent + ' for everybody and becomes read-only, so nobody can post, join or call in it. Nothing is deleted, and an owner or an admin can restore it. '
                  : 'restores the room ' + p.name + ': it comes back on the list of rooms of ' + w.parent + ', and people can post, join and call in it again. ') +
                'This is written into the room\'s own log, which its members and the hosts that copy it can read. ' +
                'Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
            });
          }
        }).then(function (r) { done(); return r; }, function (e) { done(); throw e; });
      });
    },
    'cx.roomset': function (a) {
      var p = window.keoCxView.parse(a && a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        var done = function () { if (window.keoCxFeed) window.keoCxFeed.forget(); };
        return window.keoCxWrite.roomSet({
          address: p.address, voice: a.voice, video: a.video, ephemeral: a.ephemeral, join: a.join, look: a.look,
          confirm: function (w) {
            var look = w.look || {}, bits = [];
            if (look.title !== undefined) bits.push('its title will be "' + look.title + '"');
            if (look.activity !== undefined) bits.push('the line about what is going on will be "' + look.activity + '"');
            if (look.pinned) bits.push('it will be pinned');
            return window.keoConfirm.ask({
              title: 'Change the room ' + p.address + '?', did: s.did, label: s.label, yes: 'Change it', no: 'Cancel', safe: true,
              text: 'Your webputer asked for this. If you did not just press Change it, press Cancel. keo sends the host ' + p.host + ' a signed request that sets the room ' + p.name + ' to: ' +
                (w.voice ? (w.video ? 'voice and video on' : 'voice on, video off') : 'voice and video off') + ', ' + (w.ephemeral ? 'its chat not kept' : 'its chat kept') + ', ' +
                (w.join === 'open' ? 'anyone in ' + w.parent + ' may join' : 'only people you add may join') + '. ' +
                (bits.length ? 'As for how it looks: ' + bits.join(', ') + '. ' : 'It will have no title, no line about what is going on and it will not be pinned. ') +
                (w.sealed ? 'How it looks is sealed with the room\'s key, so the host does not see it. ' : 'How it looks is NOT sealed: this room is not private, so anybody who can read the host\'s log can read it, and it cannot be taken back. ') +
                'Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
            });
          }
        }).then(function (r) { done(); return r; }, function (e) { done(); throw e; });
      });
    },
    // WHAT A CONSTELLATION SAYS ABOUT ITSELF (keo-cxwrite.js aboutSet): the description of the lounge's quick info panel, by an owner or an admin. The question is put EVERY time (no
    // grant for a sign-in: a description is rare and public to the members), worded from what this page checked itself (the address as parsed, the words as they will be kept, or that they
    // are taken away). In a private constellation the words are sealed with the group's key and the host sees that a post was made and its size; in one that is not private they go to the host in the clear, and the question says so (`public`). The world is given { address, id, seq }.
    //   cx.aboutset { address, text } -> { address, id, seq }   (text '' takes the description away)
    'cx.aboutset': function (a) {
      a = a || {};
      var p = window.keoCxView.parse(a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        var done = function () { if (window.keoCxFeed) window.keoCxFeed.forget(); };
        return window.keoCxWrite.aboutSet({
          address: p.address, text: a.text,
          confirm: function (w) {
            return window.keoConfirm.ask({
              title: w.clearing ? 'Take away what ' + p.address + ' says about itself?' : 'Change what ' + p.address + ' says about itself?', did: s.did, label: s.label,
              yes: w.clearing ? 'Take it away' : 'Change it', no: 'Cancel', safe: true,
              text: 'Your webputer asked for this. If you did not just press ' + (w.clearing ? 'Save with nothing written' : 'Save') + ', press Cancel. ' +
                (w.clearing ? 'keo takes away the description of ' + p.name + '. ' : 'keo sets the description of ' + p.name + ' to: "' + w.text + '". ') +
                (w.public === true
                  ? 'It is NOT sealed: ' + p.name + ' is a public constellation, so the words go to the host ' + p.host + ' as they are, anybody who can reach that host can read them, and it cannot be taken back (when it is changed or taken away, the old words stay in the log). '
                  : 'It is sealed with the key only the members of ' + p.name + ' hold, so the other members will read it in the lounge\'s info panel, and the host ' + p.host + ' sees that you posted, when, and how long it is, and not what it says. ' +
                    'Anybody who joins later without being given the earlier key will not see it. ') +
                'Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.'
            });
          }
        }).then(function (r) { done(); return r; }, function (e) { done(); throw e; });
      });
    },
    // THE NEXT EVENT OF A CONSTELLATION (keo-cxwrite.js eventSet; sealed in a private one, in the clear in one that is not: the question says which): title, date and time, place, set by an owner or an admin. The question is put EVERY time, worded by
    // keo-cxview.js eventSetText from what this page checked itself (the address as parsed, the words as they will be kept, how many answers stay or stop showing). The world sends
    // { address, title, start (YYYY-MM-DDTHH:MM:00+HH:MM), where?, of? (the id the feed gave the event: an edit), remove? (true takes it away: then only address and of) } and is given
    // { address, id, seq }. A change to an event that is no longer the next one, a member who is not an owner or an admin, a cluster, a plain constellation and a key that is missing
    // are all refused in words before the question.
    //   cx.eventset { address, title, start, where?, of?, remove? } -> { address, id, seq }
    'cx.eventset': function (a) {
      a = a || {};
      var p = window.keoCxView.parse(a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        var done = function () { if (window.keoCxFeed) window.keoCxFeed.forget(); };
        return window.keoCxWrite.eventSet({
          address: p.address, title: a.title, start: a.start, where: a.where, of: a.of, remove: a.remove,
          confirm: function (w) {
            return window.keoConfirm.ask({
              title: w.remove ? 'Take away the next event of ' + p.address + '?' : (w.editing ? 'Change' : 'Set') + ' the next event of ' + p.address + '?', did: s.did, label: s.label,
              yes: w.remove ? 'Remove event' : 'Save event', no: 'Cancel', safe: !w.remove,
              text: window.keoCxViewLogic.eventSetText({ name: p.name, host: p.host }, w)
            });
          }
        }).then(function (r) { done(); return r; }, function (e) { done(); throw e; });
      });
    },
    // AN ANSWER TO THE NEXT EVENT (keo-cxwrite.js rsvp): Going, Maybe or Can't go, by any member. The question is put ONCE for a constellation and sign-in (see rsvpGranted): an answer
    // is cheap to change, and a question on every press would make the buttons unusable. The world sends { address, event (the id the feed gave the event), what } and is given
    // { address, id, seq, what }. At most ten answers a minute and a hundred a day go from this device in one constellation (said in words, before the question).
    //   cx.rsvp { address, event, what: 'going' | 'maybe' | 'not_going' } -> { address, id, seq, what }
    'cx.rsvp': function (a) {
      a = a || {};
      var p = window.keoCxView.parse(a.address);
      if (!p.ok) return Promise.reject(new Error(p.error));
      return window.keoIdentity.current().then(function (s) {
        if (!s) throw new Error('Sign in first.');
        var done = function () { if (window.keoCxFeed) window.keoCxFeed.forget(); };
        var gk = reactKey(s.did, p.address);
        return window.keoCxWrite.rsvp({
          address: p.address, event: a.event, what: a.what,
          confirm: function (w) {
            if (rsvpGranted[gk] === true) return Promise.resolve(true);
            return window.keoConfirm.ask({
              title: 'Answer events in ' + p.address + '?', did: s.did, label: s.label, yes: 'Allow answers', no: 'Cancel', safe: true,
              text: window.keoCxViewLogic.eventAnswerText({ name: p.name, host: p.host }, w)
            }).then(function (yes) { if (yes === true) rsvpGranted[gk] = true; return yes; });
          }
        }).then(function (r) { done(); return r; }, function (e) { done(); throw e; });
      });
    },
    'prefs.get': function () { return window.keoWorlds.prefsGet(); },
    'prefs.set': function (a) { return window.keoWorlds.prefsSet({ key: a.key, value: a.value }); },
    // A link that leaves keo (keo-links.js): what the address says (nothing is fetched), then opening it in a new tab with no referrer. The world
    // draws the warning; this page re-checks the address before it opens anything and refuses the kinds that are never opened.
    'link.check': function (a) { return window.keoLinks.check({ url: a.url, text: a.text }); },
    'link.open': function (a) { return window.keoLinks.open({ url: a.url, text: a.text, clean: a.clean === true, trust: a.trust === true }); },
    'link.trusted': function () { return window.keoLinks.trusted(); },
    'link.untrust': function (a) { return window.keoLinks.untrust({ site: a.site }); },
    // Move to another page: the home page, a blank world, or a saved world by name. The world frame is restarted with a new
    // startup; the session stays. This is all a link would do, so the world may ask for it, but only for the signed-in identity.
    'world.go': function (a) { return go(a); },
    // Direct connections to another device and file sharing (keo-p2p.js). The connections live in this page; the world drives
    // them and gets plain-data events back (see the listener below). Received bytes never reach the world: p2p.save hands a
    // received file to the browser's download. All of it needs a signed-in identity (the invitation is signed with its device).
    'p2p.offer': function (a) { return window.keoP2p.offer({ name: a.name, expect: a.expect }); },
    'p2p.answer': function (a) { return window.keoP2p.answer({ code: a.code, name: a.name, expect: a.expect }); },
    'p2p.finish': function (a) { return window.keoP2p.finish({ id: a.id, code: a.code }); },
    'p2p.send': function (a) { return window.keoP2p.send({ id: a.id, file: a.file, name: a.name }); },
    'p2p.respond': function (a) { return window.keoP2p.respond({ id: a.id, fid: a.fid, accept: a.accept }); },
    'p2p.cancel': function (a) { return window.keoP2p.cancel({ id: a.id, fid: a.fid }); },
    'p2p.save': function (a) { return window.keoP2p.save({ id: a.id, fid: a.fid }); },
    'p2p.close': function (a) { return window.keoP2p.close({ id: a.id }); },
    'p2p.list': function () { return window.keoP2p.list(); },
    // A call in a private constellation or room (keo-cxcall.js, audio). The world can only ASK, as for a call over a connection: cx.call refuses in words what cannot be done
    // and then puts a panel in front of the person, in this page; nothing is captured until they click Join there, and there is no op that joins, answers or unmutes for
    // them. cx.call.end and cx.call.lower (the microphone off, never on) only lower what the world can do; cx.call.state reads. The events carry names and counts, never a
    // stream, a key, a ticket or somebody's identity.
    //   cx.call { address } -> { address, state: 'asking' }          cx.call.state -> { type, address, state, mic, people, names, why? } | null
    //   cx.call.lower { what: 'mic' }      cx.call.end
    'cx.call': function (a) { return window.keoCxCall.start({ address: a && a.address }); },
    'cx.call.state': function () { return window.keoCxCall.state(); },
    'cx.call.lower': function (a) { return window.keoCxCall.lower({ what: a && a.what }); },
    'cx.call.end': function () { return window.keoCxCall.end(); },
    // The calls going on in the private constellations the person is in, for the notice that tells them (keo-cxcalls.js). cx.calls answers from the last reading and starts a
    // new one in the background when it is old (at most one a minute, whoever asks); it asks the person nothing and holds nothing a key or an identity: each call is
    // { address, id, count, names }. cx.calls.dismiss hides one call (the id it was shown with) for this session; it joins nothing. Joining is cx.call and the person's click.
    'cx.calls': function () { return window.keoCxCalls.current(); },
    'cx.calls.dismiss': function (a) { return window.keoCxCalls.dismiss({ address: a && a.address, id: a && a.id }); },
    // Calls over a connection (keo-call.js). The world can only ASK: call.start puts a prompt in front of the person, in this page,
    // and nothing is captured until they click it; there is deliberately no op to accept, answer, move or hide anything. call.end
    // and call.state only lower or read what the world can do. The events below carry text only, never a stream.
    'call.start': function (a) { return window.keoCall.start({ id: a.id, audioOnly: a.audioOnly === true }); },
    'call.end': function (a) { return window.keoCall.end({ id: a.id }); },
    'call.lower': function (a) { return window.keoCall.lower({ id: a.id, what: a.what }); },
    'call.state': function () { return window.keoCall.state(); },
    // Text messages over a connection (keo-dm.js). The world sends, and PULLS what arrived: dm.take lists the waiting messages,
    // dm.done drops the ones it has saved. The events only say that something is waiting.
    'dm.send': function (a) { return window.keoDm.send({ id: a.id, text: a.text }); },
    'dm.take': function () { return window.keoDm.take(); },
    'dm.done': function (a) { return window.keoDm.done({ mids: a.mids }); },
    // The signed-in identity's message history, encrypted under it (keo-chatlog.js). Only its own conversations are reachable.
    'chat.append': function (a) { return window.keoChatLog.append({ peerDid: a.peerDid, label: a.label, k: a.k, dir: a.dir, text: a.text, at: a.at }); },
    'chat.thread': function (a) { return window.keoChatLog.thread({ peerDid: a.peerDid }); },
    'chat.threads': function () { return window.keoChatLog.threads(); },
    'chat.remove': function (a) { return window.keoChatLog.remove({ peerDid: a.peerDid }); },
    // Friends (keo-friend.js, keo-contacts.js). Messages, calls and file offers work only between friends: the person here checks the
    // other device's eight words and adds it, in a dialog this page draws. The world can only ASK for that dialog, list who has been
    // added, read OUR words (to show them) and ask to remove a friend (the person confirms in this page). It cannot add, answer or hide.
    'friend.start': function (a) { return window.keoFriend.start({ id: a.id }); },
    'friend.list': function () { return window.keoFriend.list(); },
    'friend.words': function () { return window.keoFriend.myWords(); },
    'friend.remove': function (a) { return window.keoFriend.remove({ did: a.did }); },
    // Introductions (keo-intro.js): the screen with our QR code, and the one that reads someone else's and adds them after the eight-word
    // check. The world can only ASK for a screen to open. It is handed no text, no address and no answer; it cannot fill, add or close.
    'intro.show': function () { return window.keoIntro.show(); },
    'intro.read': function () { return window.keoIntro.read(); },
    // Friends on the local network (keo-lan.js), in the desktop app: who of the friends is on this network, whether this device is
    // visible to them, and a dial to one of them (the ordinary connection, its two codes carried over the network). The world gets
    // names and DIDs and a connection id, never an address, a tag or a code. Elsewhere `available` is false and a dial is refused.
    'lan.status': function () { return window.keoLan.status(); },
    'lan.visible': function (a) { return window.keoLan.setVisible({ on: a.on }); },
    'lan.dial': function (a) { return window.keoLan.dial({ did: a.did }); },
    // Adding an identity to a second device (keo-enroll.js). The world can only ASK for the dialog, naming which side it is: 'new' (this
    // device wants an identity) or 'old' (the identity signed in here is to be added to another device). The words, the codes and the
    // passkey prompt are all in this page's dialog; there is no op that fills it in, approves, or reads what is in it.
    'enroll.open': function (a) { return window.keoEnroll.start({ mode: a.mode }); },
    // Moving the signed-in identity's saved worlds and library to another webputer, as a file (keo-transfer.js). The world can only ASK for
    // the dialog: what is saved, what is added and the file chosen are all in this page's dialog, by real clicks.
    'transfer.open': function () { return window.keoTransfer.start(); },
    // The world's answer to 'leaving' (see keoPrepareToLeave below): its exit warning is off. Harmless when nothing waits.
    'exit.ready': function () { var w = leaveWaiting; if (w) w(); return !!w; },
    // The vault asked to be shown (its "Unlock with passkey" button needs a click inside its own frame), or hidden again.
    'vault.frame': function (a) { vault.classList.toggle('shown', !!a.shown); return true; }
  };
  // The ops that run a host: one op for each thing the host's admin route does (ADMIN_WORLD_OPS), each naming its fields, none a way to send the host anything else.
  Object.keys(ADMIN_WORLD_OPS).forEach(function (k) { OPS[k] = function (a) { return hostAdmin(ADMIN_WORLD_OPS[k], a); }; });

  // For code in THIS page that reloads it on the person's own click (the link dialog): asks the world to lift its exit warning and
  // resolves when it says it has (op 'exit.ready'), so the reload does not raise the browser's "Leave site?" prompt. The timer is only
  // for a world that is not up, which has no warning to lift. Not for anything the world can start: a reload it wants goes through an op.
  var leaveWaiting = null;
  window.keoPrepareToLeave = function () {
    return new Promise(function (resolve) {
      var done = false;
      function fin() { if (done) return; done = true; if (leaveWaiting === fin) leaveWaiting = null; resolve(); }
      leaveWaiting = fin;
      toWorld({ keo: 1, event: 'leaving' });
      setTimeout(fin, 1500);
    });
  };

  // Events from the connections go to the world as {keo:1, event:'p2p', data}. They are not queued: a world that is not up yet (or
  // is restarting) misses them, and asks p2p.list for the current state when it starts.
  window.keoP2p.onEvent(function (data) { toWorld({ keo: 1, event: 'p2p', data: data }); });
  // Call events go the same way, as {keo:1, event:'call', data}; ask call.state for the call at hand when a listener starts.
  window.keoCall.onEvent(function (data) { toWorld({ keo: 1, event: 'call', data: data }); });
  window.keoCxCall.onEvent(function (data) { toWorld({ keo: 1, event: 'cxcall', data: data }); });
  window.keoDm.onEvent(function (data) { toWorld({ keo: 1, event: 'dm', data: data }); });
  window.keoFriend.onEvent(function (data) { toWorld({ keo: 1, event: 'friend', data: data }); });
  window.keoIntro.onEvent(function (data) { toWorld({ keo: 1, event: 'friend', data: data }); });   // adding a friend from an introduction is told the same way
  window.keoLan.onEvent(function (data) { toWorld({ keo: 1, event: 'lan', data: data }); });
  window.keoPhone.onEvent(function (data) { toWorld({ keo: 1, event: 'phone', data: data }); });
  window.keoEnroll.onEvent(function (data) { toWorld({ keo: 1, event: 'enroll', data: data }); });
  window.keoTransfer.onEvent(function (data) { toWorld({ keo: 1, event: 'transfer', data: data }); });
  // The person asked, in the toolbar popup, to reconnect to a friend: {keo:1, event:'reconnect', data:{did, name}}. The world opens its
  // Connect a device window for it and makes the invitation (p2p.offer with `expect`); this page only says that it was asked.
  window.keoStatus.onReconnect(function (data) { toWorld({ keo: 1, event: 'reconnect', data: data }); });
  // Other things the person asked for in the popup: {keo:1, event:'open', data:{what:'chat'|'connect'|'signout', did?, name?}}. Signing
  // out goes through the world so that its bridge lifts the exit warning around it (world/keo-bridge.js); this page only says it was asked.
  window.keoStatus.onOpen(function (data) { toWorld({ keo: 1, event: 'open', data: data }); });
  // Connections, a call under way (closing its connection ends it and stops the camera and microphone) and messages nobody has taken
  // yet belong to the identity that was signed in. However its session ends (sign-out, expiry, removal), they go with it: the
  // connections were proven with that identity's device key, and the next one to sign in must not inherit them.
  // A copy of the identity goes to the chosen folder whenever its log grows here (a device linked): it is written, or marked as owed with the reason, by keoBackupDest.afterChange.
  // The file can only be made for the signed-in identity: when it is not that one (the session ended while a device was being linked) the copy stays owed, with no error kept,
  // because the next sign-in makes that error untrue.
  window.keoIdentity.onLogGrew(function (did, kind) {
    var why = kind === 'mailkey' ? 'Your identity published a mail key after your last backup copy.' : kind === 'pq' ? 'Your quantum-safe keys changed after your last backup copy.' : 'A device was linked after your last backup copy.';
    return window.keoIdentity.current().then(function (s) {
      var exporter = s && s.did === did ? exportCopy : function () { var e = new Error('Sign in as this identity first.'); e.silent = true; throw e; };
      return window.keoBackupDest.afterChange(did, why, exporter);
    });
  });
  window.keoIdentity.onEnd(function () { window.keoP2p.closeAll(); window.keoCxCall.reset(); window.keoDm.clear(); window.keoFriend.reset(); window.keoCards.reset(); window.keoIntro.reset(); window.keoLan.reset(); window.keoPoint.reset(); window.keoPhone.reset(); window.keoEnroll.reset(); window.keoTransfer.reset(); window.keoLibrary.reset(); window.keoContacts.clear(); window.keoWiki.reset(); window.keoHostClient.reset(); reactGranted = {}; sayGranted = {}; rsvpGranted = {}; });

  window.addEventListener('message', function (ev) {
    var m = ev.data;
    if (ev.source === world.contentWindow) {
      if (m && m.keo === 1 && typeof m.op === 'string') {
        if (!Object.prototype.hasOwnProperty.call(OPS, m.op)) return replyErr(m.id, new Error('keo shell: unknown op ' + m.op));
        var run;
        try { run = Promise.resolve(OPS[m.op](m.args || {})); } catch (e) { run = Promise.reject(e); }
        run.then(function (r) { replyOk(m.id, r, Object.prototype.hasOwnProperty.call(GIVES_ANSWER, m.op) && r instanceof ArrayBuffer ? [r] : []); }, function (e) { replyErr(m.id, e); });
        return;
      }
      // untagged {id, op, args} is the vault protocol: forward to the vault page, which checks it again itself
      if (m && typeof m.op === 'string' && m.id !== undefined && !m.keo) {
        try { vault.contentWindow.postMessage({ id: m.id, op: m.op, args: m.args || {} }, EXT_ORIGIN); } catch (e) {}
      }
      return;
    }
    if (ev.source === vault.contentWindow && ev.origin === EXT_ORIGIN) {
      // a reply from the vault ({id, ok, result|error}): hand it to the world as is
      if (m && m.id !== undefined && typeof m.ok === 'boolean') toWorld(m);
    }
  });

  // The vault starts now, with the listener in place. The world starts only when keo-gate.js calls
  // start(), so its first request cannot arrive unheard and cannot arrive before it is known how to enter.
  vault.src = 'vault.html';
  // Where a signed-in identity lands on entering: the world it saved last, else (a new identity, or nothing saved) its home page.
  // A last world that cannot be read does not lock the person out: they land on the home page with a warning.
  // The wiki page this tab was on, when the tab is refreshed (keo-identity.js keeps it with the tab's session): a refresh lands on it again, as
  // it does on the same saved world. The shell checks it again like any move to a page, and a page that cannot be gone to now (it was removed)
  // is not an error: the person lands where signing in lands.
  function rememberedPage(session) {
    var p = window.keoIdentity.place();
    if (!p) return Promise.resolve(null);
    if (p.kind === 'wikiindex') {
      // The wiki's index, with the page that was open in it if that can still be gone to (else the index alone).
      return Promise.resolve().then(function () { return p.id ? window.keoWiki.pages().locate({ id: p.id }).then(function (page) { return page.id; }, function () { return null; }) : null; })
        .then(function (open) { return { kind: 'wikiindex', session: session, open: open, newPage: false }; }, function () { return null; });
    }
    if (p.kind === 'lounge') return loungeStart(session, p.address).then(function (s) { return s; }, function () { return null; });
    if (p.kind === 'postcards') return Promise.resolve({ kind: 'postcards', session: session, view: p.view });
    if (p.kind !== 'wiki') return Promise.resolve(null);
    return Promise.resolve().then(function () { return window.keoWiki.pages().locate({ id: p.id }); })
      .then(function (page) { return { kind: 'wiki', session: session, id: page.id, name: page.name, held: page.held }; }, function () { return null; });
  }
  // What a start remembers for a refresh: the wiki page, or the wiki's index with the page open in it, or nothing (moving to a world, the home
  // page or a new blank world forgets it, so a refresh there lands where it always did).
  function placeOf(s) {
    if (s && s.kind === 'lounge') return { kind: 'lounge', address: s.address };
    if (s && s.kind === 'postcards') return { kind: 'postcards', view: s.view };
    if (s && s.kind === 'wiki') return { kind: 'wiki', id: s.id };
    if (s && s.kind === 'wikiindex') return { kind: 'wikiindex', id: s.open || null };
    return null;
  }
  // The wiki's index tells which page it shows, or none, so that a refresh comes back to it. Only a world that was started as the index may
  // say so (a world that has since been replaced, or any other, cannot move this tab's place), and the page is checked like any move to one.
  function wikiHere(a) {
    if (!startup || startup.kind !== 'wikiindex') return Promise.reject(new Error('That can only be said from the wiki.'));
    var mine = startup;
    return Promise.resolve().then(function () { return a && (a.id || a.name) ? window.keoWiki.pages().locate({ id: a.id, name: a.name }) : null; }).then(function (p) {
      if (startup !== mine) return false;             // the world moved on while the page was being checked
      mine.open = p ? p.id : null;
      return window.keoIdentity.setPlace(placeOf(mine));
    });
  }
  // The lounge of a constellation on the person's list, as the world (like the wiki's index: the blank world, and the lounge fills it). Only an address
  // that is on the list can be gone to, so a world cannot make the shell start a page for a host the person has not added; an address that has since
  // left the list is refused (a refresh that cannot return there lands where signing in lands, see rememberedPage). The one exception is a constellation that is NOT
  // private: its log is public and nothing is added to the list or asked of the person, so a listed one can be looked at before it is joined. One plain GET of the
  // host's public page (the same read as cx.lookup) says which; a private one that is not on the list is refused as before, and so is an address the host does not hold.
  function loungeStart(session, address) {
    if (!window.keoCxView || !window.keoCxList) return Promise.reject(new Error('The code that reads constellations is not loaded.'));
    var p = window.keoCxView.parse(address);
    if (!p.ok) return Promise.reject(new Error(p.error));
    var start = { kind: 'lounge', session: session, address: p.address, name: p.name };
    return window.keoCxList.list().then(function (listed) {
      if (listed.some(function (g) { return g.host === p.host && g.name === p.name; })) return start;
      var notListed = p.address + ' is not on your list. Add it from the Constellations window first.';
      return window.keoHostClient.lookup({ host: p.host, name: p.name }).then(function (l) {
        if (l.sealed) throw new Error(notListed);
        return start;
      });
    });
  }
  function landing(session) {
    return rememberedPage(session).then(function (page) { return page || worldLanding(session); });
  }
  function worldLanding(session) {
    var startup = { kind: 'homestar', session: session };
    return window.keoWorlds.last().then(function (last) {
      if (last) startup = { kind: 'world', session: session, name: last.name, doc: last.doc };
      return startup;
    }, function (e) {
      startup.warning = 'Your last saved world could not be opened: ' + (e && e.message || e);
      return startup;
    });
  }

  function go(a) {
    return window.keoIdentity.current().then(function (session) {
      if (!session) throw new Error('Sign in to move between pages.');
      var kind = String(a.kind);
      // 'enter': what the sign-in dialog does after a sign-in or a create. The world asks for it once the dialog has a
      // session; the choice of page stays with this page.
      if (kind === 'enter') return landing(session);
      if (kind === 'homestar') return { kind: kind, session: session };
      if (kind === 'blank') {
        // A blank world may be given its name up front ("New world"): the world then saves it under that name as soon as it is up,
        // so it is in the library at once. A name that is taken is refused here, so creating can never replace a saved world.
        if (a.name === undefined || a.name === null || a.name === '') return { kind: kind, session: session };
        // `template` names a preset the world starts from; the world fills it in once it is up (world/keo-boot.js). Only the known names pass.
        var template = window.keoWorlds.cleanTemplate(a.template);
        return window.keoWorlds.has({ name: a.name }).then(function (taken) {
          if (taken) throw new Error('A world named "' + String(a.name).trim() + '" already exists.');
          var next = { kind: kind, session: session, name: String(a.name).replace(/\s+/g, ' ').trim().slice(0, 128) };
          if (template) next.template = template;
          return next;
        });
      }
      if (kind === 'wiki') {
        // A page kept on this device is a world of its own, as a page of a wiki is on a host: the world starts blank and the page fills it
        // (world/keo-boot.js): its reading view when the device holds it (`held`), the editor for a new name that nothing has written yet.
        // Nothing is saved as a world and it is not "the world saved last", so a reload or a new sign-in lands on that
        // world (or the home page), not on the page. The shell says which page it is (and refuses a page of someone else's that it does not
        // hold) before the world is replaced.
        return window.keoWiki.pages().locate({ id: a.id, name: a.name }).then(function (p) { return { kind: 'wiki', session: session, id: p.id, name: p.name, held: p.held }; });
      }
      if (kind === 'lounge') return loungeStart(session, a.address);
      // The postcards page (Studio and Stamps): the blank world, and the page fills it, as the wiki's index does.
      if (kind === 'postcards') return { kind: 'postcards', session: session, view: a.view === 'stamps' ? 'stamps' : 'studio' };
      if (kind === 'wikiindex') {
        // The person's wiki on this device: the blank world with the index of their pages in it, which may start with a page open (`id`, only
        // if the shell can go to it: otherwise the index alone, which is not an error) and may ask for the new-page dialog (`newPage`, once:
        // a refresh does not ask again, as the host's "?new=1" is used up).
        return Promise.resolve().then(function () { return a.id ? window.keoWiki.pages().locate({ id: a.id }).then(function (p) { return p.id; }, function () { return null; }) : null; })
          .then(function (open) { return { kind: 'wikiindex', session: session, open: open, newPage: a.newPage === true }; });
      }
      if (kind !== 'world') throw new Error('Unknown page kind.');
      return window.keoWorlds.load({ name: a.name }).then(function (w) {
        if (!w) throw new Error('No such saved world.');
        return window.keoWorlds.setLast({ name: w.name }).then(function () { return { kind: 'world', session: session, name: w.name, doc: w.doc }; });
      });
    }).then(function (next) {
      startup = next;
      // The editors of the world being replaced are gone with it: their editing sessions are given up now, not left for later ones to push out.
      window.keoWiki.closePages();
      // Written before the frame is replaced, so a refresh a moment later already finds it.
      return window.keoIdentity.setPlace(placeOf(next)).then(function () {
        world.src = 'about:blank';
        setTimeout(function () { world.src = 'world.html'; }, 0);
        return true;
      });
    });
  }
  window.keoShell = {
    landing: landing,
    start: function (s) {
      if (startup) return;           // once per page: another identity means signing out, which reloads this page
      startup = s;
      window.keoIdentity.setPlace(placeOf(s));     // a refresh that could not return to the page leaves nothing behind that points at it
      world.src = 'world.html';
    }
  };
})();
