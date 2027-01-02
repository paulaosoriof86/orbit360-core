// Identidad del cliente con Firebase Authentication y llamadas a la función del portal.
// La demostración reemplaza este objeto por uno con datos ficticios.
window.Acceso = (() => {
  let listo;
  function iniciar() {
    return listo = listo || (async () => {
      const c = window.CONTIGO || {}; if (!c.firebase || !c.empresa) throw new Error('A&S Contigo todavía no está disponible.');
      const b = 'https://www.gstatic.com/firebasejs/' + c.sdk + '/', [A, U, F] = await Promise.all([import(b + 'firebase-app.js'), import(b + 'firebase-auth.js'), import(b + 'firebase-functions.js')]);
      const app = A.initializeApp(c.firebase, 'contigo'), auth = U.getAuth(app); auth.languageCode = 'es';
      return { U, auth, llamar: F.httpsCallable(F.getFunctions(app, 'us-central1'), 'orbit360ContigoPortal', { timeout: 60000 }) };
    })();
  }
  const MENSAJE = { 'auth/invalid-credential': 'El correo o la contraseña no coinciden.', 'auth/wrong-password': 'El correo o la contraseña no coinciden.', 'auth/user-not-found': 'El correo o la contraseña no coinciden.', 'auth/too-many-requests': 'Hubo muchos intentos. Espere unos minutos y vuelva a probar.', 'auth/email-already-in-use': 'Ese correo ya tiene contraseña. Ingrese con ella para activar su acceso.', 'auth/weak-password': 'Elija una contraseña más larga.', 'auth/network-request-failed': 'No hay conexión. Revise su internet.', 'auth/user-disabled': 'Este acceso está cerrado. Hable con su asesor.' };
  const con = fn => async (...a) => { try { return await fn(await iniciar(), ...a); } catch (e) { const m = MENSAJE[e.code]; if (m) throw Object.assign(new Error(m), { codigo: e.code }); throw e; } };
  return {
    escuchar: async fn => { const { U, auth } = await iniciar(); return U.onAuthStateChanged(auth, u => fn(u ? { correo: u.email, verificado: u.emailVerified } : null)); },
    entrar: con(({ U, auth }, c, k) => U.signInWithEmailAndPassword(auth, c, k)),
    crear: con(async ({ U, auth }, c, k) => { const r = await U.createUserWithEmailAndPassword(auth, c, k); await U.sendEmailVerification(r.user, { url: location.origin + location.pathname }); }),
    verificar: con(({ U, auth }) => U.sendEmailVerification(auth.currentUser, { url: location.origin + location.pathname })),
    // Siempre responde igual, exista o no la cuenta.
    recuperar: async c => { const { U, auth } = await iniciar(); try { await U.sendPasswordResetEmail(auth, c); } catch (e) { if (e.code === 'auth/network-request-failed' || e.code === 'auth/too-many-requests') throw new Error(MENSAJE[e.code]); } },
    refrescar: con(async ({ auth }) => { await auth.currentUser.reload(); await auth.currentUser.getIdToken(true); return { correo: auth.currentUser.email, verificado: auth.currentUser.emailVerified }; }),
    salir: con(({ U, auth }) => U.signOut(auth)),
    async llamar(accion, datos) {
      const { llamar } = await iniciar();
      try { return (await llamar(Object.assign({ tenantId: window.CONTIGO.empresa, accion }, datos))).data; } catch (e) { const interno = ['functions/internal', 'functions/unavailable', 'functions/deadline-exceeded', 'functions/unknown', 'functions/not-found'].includes(e.code) && !(e.details && e.details.code) && !/[áéíóú]| cuenta| solicitud/.test(e.message); throw Object.assign(new Error(interno ? 'No pudimos conectar. Intente de nuevo en un momento.' : e.message), { codigo: (e.details && e.details.code) || e.code }); }
    }
  };
})();
