/* ============================================================
   Orbit 360 · Bootstrap productivo read-only P0
   Fecha: 2026-07-23

   Owner explícito y fail-closed. No se autoejecuta, no contiene
   configuración, no autoriza escrituras y deriva tenant solo desde
   la membership autenticada.
   ============================================================ */
(function () {
  'use strict';

  window.Orbit = window.Orbit || {};

  var VERSION = 'p0-m2-20260723';
  var TENANT_SOURCE = 'membership_only';
  var WRITE_AUTHORIZED = false;
  var DEFAULT_SNAPSHOT_TIMEOUT_MS = 20000;
  var REQUIRED_DEPENDENCIES = Object.freeze([
    'environmentProvider', 'firebaseAdapter', 'authProvider', 'membershipProvider'
  ]);
  var REQUIRED_CONTRACTS = Object.freeze([
    'membershipMultirolEffectiveP0',
    'tenantAccessPolicyProductP0',
    'productQueryPlannerP0',
    'tenantCanonicalPathsP0',
    'backendProductReadinessP0',
    'createFirestoreProductReadOnlyStoreP0'
  ]);

  function text(value) {
    return String(value == null ? '' : value).trim();
  }

  function clone(value) {
    try { return JSON.parse(JSON.stringify(value)); }
    catch (error) { return value && typeof value === 'object' ? Object.assign({}, value) : value; }
  }

  // B4-003 scoped-only resolution of a stale static module visibility check.
  // The effective module gate and the server callable must BOTH authorize.
  // Never promote a denied/foreign scope or a malformed tenant plan.
  function protectedReadRolePlan(collection, membership, selected, compiled, protectedAccess) {
    // Membership defaults enumerate modules; they are not authority to ignore
    // an explicit denial in the authenticated tenant matrix. Apply only a
    // veto here: a true/absent matrix entry never repairs a denied query plan.
    if (protectedAccess && compiled && typeof compiled === 'object') {
      var normalized = function (value) {
        return String(value == null ? '' : value).trim().normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '').toLowerCase()
          .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      };
      var permissions = protectedAccess.rolePermissions || {};
      var denied = Object.keys(permissions).some(function (roleKey) {
        if (normalized(roleKey) !== normalized(selected)) return false;
        var modules = permissions[roleKey];
        return modules && typeof modules === 'object' && !Array.isArray(modules) &&
          Object.keys(modules).some(function (moduleKey) {
            return normalized(moduleKey) === normalized(compiled.module) &&
              modules[moduleKey] && modules[moduleKey].ver === false;
          });
      });
      if (denied) {
        return Object.assign({}, compiled, { ok: false, denied: true,
          scope: 'none', writeAuthorized: false,
          constraints: (Array.isArray(compiled.constraints) ? compiled.constraints : [])
            .concat([{ field: '__deny__', op: '==', value: true }]),
          errors: (Array.isArray(compiled.errors) ? compiled.errors : [])
            .concat(['PROTECTED_TENANT_MODULE_EXPLICIT_DENIAL']),
          protectedReadAuthorization: 'PROTECTED_TENANT_MODULE_EXPLICIT_DENIAL' });
      }
    }
    var moduleKey = collection === 'negocios' ? 'leads' :
      collection === 'gestiones' ? 'ops' :
      collection === 'reclamos' ? 'siniestros' : '';
    if(!moduleKey || String(selected||'').toLowerCase() !== 'operativo' ||
       !compiled || compiled.ok !== false) return compiled;
    var errors = Array.isArray(compiled.errors) ? compiled.errors : [];
    if(errors.length !== 1 || errors[0] !== 'modulo_no_visible' ||
       compiled.module !== moduleKey ||
       ['own','team','all'].indexOf(String(compiled.scope||'')) < 0) return compiled;
    var constraints = Array.isArray(compiled.constraints) ? compiled.constraints : [];
    var tenant = constraints.filter(function(c){return c&&c.field==='tenantId'&&
      c.op==='=='&&c.value===membership.tenantId;});
    if(tenant.length!==1 || constraints.some(function(c){return c&&c.field==='__deny__';}))
      return compiled;
    var access=window.Orbit&&window.Orbit.access;
    if(!access||typeof access.can!=='function'||
       access.can(moduleKey,'view')!==true) return compiled;
    // This plan is still used solely to request the independently scoped
    // Preview callable; it is not an access grant or a Firestore Rules bypass.
    return Object.assign({},compiled,{ok:true,errors:[],
      protectedReadAuthorization:'EFFECTIVE_MODULE_VIEW_PLUS_SERVER_SCOPED_CALLABLE'});
  }
  // Every assigned role needs its own effective-module projection.
  // Never carry old Dirección/Operativo modules into Asesor or vice versa.
  // Server callable and query scope enforce permissions independently.
  function protectedRoleMembership(membership, selected) {
    var member = Object.assign({}, membership || {}, { activeRole: selected });
    var owner = window.Orbit && window.Orbit.membershipMultirolEffectiveP0;
    var modules = owner && typeof owner.effectiveModules === 'function'
      ? owner.effectiveModules(member) : null;
    // A missing evaluator never grants broad access.
    member.modulesVisible = Array.isArray(modules) ? modules.slice() : [];
    return member;
  }
  // Select the already-assigned role before the first protected request. The
  // session owner cannot read its saved view until the auth projection has
  // been installed, which happens only after the required server snapshots.
  // Never treat this local view preference as a permission grant.
  function protectedStartupMembership(membership) {
    var wanted = '';
    try {
      var saved = JSON.parse(window.localStorage.getItem('orbit360_effective_role_view') || 'null');
      wanted = text(saved && saved.role);
      var taxonomy = window.Orbit && window.Orbit.productRoleTaxonomyP0;
      if (wanted && taxonomy && typeof taxonomy.canonicalRole === 'function')
        wanted = text(taxonomy.canonicalRole(wanted));
    } catch (_) { wanted = ''; }
    var normalize = function (value) {
      return text(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '_');
    };
    var selected = (membership.roles || []).find(function (role) {
      return wanted && normalize(role) === normalize(wanted);
    });
    // Even when the saved role already equals the active role, refresh its
    // effective modules from the assigned-role catalog before query planning.
    // A stale modulesVisible snapshot cannot suppress an approved collection
    // or inherit permissions from a different role. The callable independently
    // verifies server-owned entitlements, scope and tenant on every request.
    return protectedRoleMembership(membership, selected || membership.activeRole);
  }
  // B4_003_PROTECTED_ROLE_QUERY_PARITY_END

  function protectedAccessPolicy(membership) {
    var owner = window.Orbit && window.Orbit.domainConfig;
    if (!owner || typeof owner.ensure !== 'function' || typeof owner.status !== 'function' ||
        typeof owner.peekReadOnly !== 'function')
      throw new Error('PROTECTED_ACCESS_POLICY_OWNER_REQUIRED');
    var status = owner.status();
    if (!status || status.tenantId !== membership.tenantId)
      throw new Error('PROTECTED_ACCESS_POLICY_TENANT_MISMATCH');
    var access = (Array.isArray(status.domains) ? status.domains : [])
      .find(function (row) { return row && row.domain === 'access'; });
    if (!access || access.source !== 'protected' || access.syncPending !== false)
      throw new Error('PROTECTED_ACCESS_POLICY_NOT_CONFIRMED');
    var config = owner.peekReadOnly('access');
    if (!config || config.schemaVersion !== 'gravicentra-access-policy-v1' ||
        !config.rolePermissions || typeof config.rolePermissions !== 'object' ||
        Array.isArray(config.rolePermissions))
      throw new Error('PROTECTED_ACCESS_POLICY_INVALID');
    return config;
  }

  async function ensureProtectedAccessPolicy(membership) {
    var owner = window.Orbit && window.Orbit.domainConfig;
    if (!owner || typeof owner.ensure !== 'function')
      throw new Error('PROTECTED_ACCESS_POLICY_OWNER_REQUIRED');
    // Reuse the existing protected read and its in-flight deduplication before
    // any startup/deferred collection attaches. A local/fallback policy never
    // becomes a temporary permanent denial, nor permits an early HTTP request.
    var result = await owner.ensure('access');
    // Fresh get() preserves the backend source; cached ensure() returns
    // "protected". In both cases the owner's metadata below must independently
    // confirm a protected, synchronized snapshot for this authenticated tenant.
    if (!result || result.ok !== true ||
        ['protected','canonical','canonical_readonly_baseline','preview_uat'].indexOf(result.source) < 0 ||
        result.exists === false ||
        result.syncPending === true)
      throw new Error('PROTECTED_ACCESS_POLICY_NOT_CONFIRMED');
    var policy = protectedAccessPolicy(membership);
    // ensure() does not retain existence in its cached result. Its empty
    // defaults must not be confused with an explicitly empty server document.
    // Re-read only this ambiguous cache case through the existing read owner;
    // an already configured A&S matrix needs no extra request or new state.
    if (result.cached === true && Object.keys(policy.rolePermissions).length === 0) {
      if (typeof owner.get !== 'function')
        throw new Error('PROTECTED_ACCESS_POLICY_OWNER_REQUIRED');
      result = await owner.get('access');
      if (!result || result.ok !== true || result.exists !== true ||
          ['canonical','canonical_readonly_baseline','preview_uat'].indexOf(result.source) < 0 ||
          result.syncPending === true || !result.config ||
          typeof result.config !== 'object' || Array.isArray(result.config))
        throw new Error('PROTECTED_ACCESS_POLICY_NOT_CONFIRMED');
      policy = protectedAccessPolicy(membership);
    }
    return policy;
  }

  function unique(values) {
    var out = [];
    (Array.isArray(values) ? values : []).forEach(function (value) {
      var clean = text(value);
      if (clean && out.indexOf(clean) < 0) out.push(clean);
    });
    return out;
  }

  function createState() {
    return {
      version: VERSION,
      mode: 'product',
      phase: 'created',
      ready: false,
      readOnly: true,
      writeAuthorized: false,
      tenantSource: TENANT_SOURCE,
      tenantId: '',
      activeRole: '',
      assignedRoles: [],
      countries: [],
      collections: [],
      errors: [],
      failurePhase: '',
      failureCode: '',
      failureDetailCode: '',
      lastTransitionAt: new Date().toISOString()
    };
  }

  function transition(state, phase, patch) {
    state.phase = phase;
    state.lastTransitionAt = new Date().toISOString();
    Object.assign(state, patch || {});
    try {
      window.dispatchEvent(new CustomEvent('orbit:product-readonly-bootstrap', {
        detail: sanitizeState(state)
      }));
    } catch (error) {}
  }

  function sanitizeState(state) {
    return {
      version: state.version,
      mode: state.mode,
      phase: state.phase,
      ready: state.ready === true,
      readOnly: true,
      writeAuthorized: false,
      tenantSource: TENANT_SOURCE,
      tenantId: text(state.tenantId),
      activeRole: text(state.activeRole),
      assignedRoleCount: Array.isArray(state.assignedRoles) ? state.assignedRoles.length : 0,
      countryCount: Array.isArray(state.countries) ? state.countries.length : 0,
      collectionCount: Array.isArray(state.collections) ? state.collections.length : 0,
      // These values come from our own finite state machine, never from an
      // untrusted server error, membership document or user identity.
      failurePhase: text(state.failurePhase),
      failureCode: text(state.failureCode),
      failureDetailCode: text(state.failureDetailCode),
      // The bootstrap event is also observed by the browser QA harness.
      // Backend exception text must never be projected into that event.
      errors: state.phase === 'blocked' ? [text(state.failureCode) || 'BOOTSTRAP_FAILED'] : unique(state.errors),
      lastTransitionAt: state.lastTransitionAt
    };
  }

  function safeFailureCode(error, phase) {
    var message = text(error && (error.message || error));
    if (message === 'product_store_readiness_timeout') return 'STORE_READINESS_TIMEOUT';
    if (message === 'product_store_blocked:snapshot-error') return 'STORE_SNAPSHOT_ERROR';
    if (message === 'product_store_blocked:attach-error') return 'STORE_ATTACH_ERROR';
    if (message.indexOf('product_store_blocked:') === 0) return 'STORE_BLOCKED';
    if (message.indexOf('membership_invalid:') === 0 || message === 'tenant_membership_invalido')
      return 'MEMBERSHIP_REJECTED';
    if (message.indexOf('product_readiness_blocked:') === 0) return 'READINESS_CONTRACT_REJECTED';
    if (message === 'PROTECTED_READ_PROVIDER_MISSING') return 'PROTECTED_PROVIDER_MISSING';
    if (message === 'snapshots_no_adjuntos') return 'SNAPSHOTS_NOT_ATTACHED';
    // A finite allowlist prevents leaking Firebase messages, emails, UIDs,
    // document paths, auth tokens or other personal information to console.
    var stages = {
      environment: 'ENVIRONMENT_FAILED', authentication: 'AUTHENTICATION_FAILED',
      membership: 'MEMBERSHIP_FAILED', planning: 'PLANNING_FAILED',
      attaching: 'ATTACHING_FAILED', 'waiting-snapshots': 'SNAPSHOT_READ_FAILED',
      installing: 'INSTALLING_FAILED'
    };
    return stages[phase] || 'BOOTSTRAP_FAILED';
  }

  // Diagnostic taxonomy is deliberately finite. Snapshot errors may include
  // Firebase messages or document identifiers, which must never reach console,
  // the login surface or QA evidence from this authenticated browser.
  function safeFailureDetail(error, store) {
    var message = text(error && (error.message || error));
    if (message.indexOf('product_readiness_blocked:') === 0) {
      if (message.indexOf('auth_email_no_verificado') >= 0) return 'READINESS_EMAIL_UNVERIFIED';
      if (message.indexOf('membresia_') >= 0) return 'READINESS_MEMBERSHIP_INVALID';
      if (message.indexOf('store_') >= 0) return 'READINESS_STORE_INVALID';
      return 'READINESS_OTHER';
    }
    if (message.indexOf('membership_invalid:') === 0) return 'MEMBERSHIP_INVALID';
    if (message === 'PROTECTED_READ_PROVIDER_MISSING') return 'PROVIDER_MISSING';
    // Bootstrap membership can fail before a Firestore snapshot exists.
    // Expose only stable SDK categories. Never log the identity or response.
    var functionErrors = {
      'functions/unauthenticated': 'FUNCTION_UNAUTHENTICATED',
      'functions/permission-denied': 'FUNCTION_PERMISSION_DENIED',
      'functions/unavailable': 'FUNCTION_UNAVAILABLE',
      'functions/deadline-exceeded': 'FUNCTION_DEADLINE_EXCEEDED',
      'functions/internal': 'FUNCTION_INTERNAL'
    };
    var directCode = text(error && error.code);
    if (Object.prototype.hasOwnProperty.call(functionErrors, directCode)) return functionErrors[directCode];
    if (message === 'PROTECTED_BOOTSTRAP_MEMBERSHIP_INVALID') return 'MEMBERSHIP_INVALID';
    if (message === 'PROTECTED_BOOTSTRAP_RESPONSE_INVALID') return 'SERVER_RESPONSE_INVALID';

    var snapshot = {};
    try { snapshot = store && typeof store._productStatus === 'function' ? store._productStatus() : {}; }
    catch (_) {}
    var failures = snapshot && snapshot.snapshotErrors && typeof snapshot.snapshotErrors === 'object'
      ? Object.values(snapshot.snapshotErrors).map(text) : [];
    if (!failures.length) return message === 'product_store_readiness_timeout' ? 'STORE_TIMEOUT_UNCLASSIFIED' : 'NONE';
    var categories = [
      ['PROTECTED_READ_COUNTRY_MISMATCH', 'COUNTRY_MISMATCH'],
      ['PROTECTED_READ_TENANT_MISMATCH', 'TENANT_MISMATCH'],
      ['PROTECTED_READ_DUPLICATE_OR_MISSING_ID', 'DUPLICATE_OR_MISSING_ID'],
      ['PROTECTED_READ_RESPONSE_INVALID', 'RESPONSE_INVALID'],
      ['PROTECTED_READ_SERVER_RESPONSE_INVALID', 'SERVER_RESPONSE_INVALID'],
      ['PROTECTED_READ_ROLE_NOT_ASSIGNED', 'ROLE_NOT_ASSIGNED'],
      ['PROTECTED_READ_PLAN_DENIED', 'PLAN_DENIED'],
      ['PROTECTED_READ_COUNTRY_DENIED', 'COUNTRY_DENIED'],
      ['PROTECTED_READ_PAGE_LIMIT', 'PAGE_LIMIT'],
      ['PROTECTED_READ_CURSOR_INVALID', 'CURSOR_INVALID'],
      ['functions/unauthenticated', 'FUNCTION_UNAUTHENTICATED'],
      ['functions/permission-denied', 'FUNCTION_PERMISSION_DENIED'],
      ['functions/deadline-exceeded', 'FUNCTION_DEADLINE_EXCEEDED'],
      ['functions/unavailable', 'FUNCTION_UNAVAILABLE'],
      ['functions/internal', 'FUNCTION_INTERNAL']
    ];
    for (var i = 0; i < categories.length; i += 1) {
      if (failures.some(function (value) { return value.indexOf(categories[i][0]) >= 0; }))
        return categories[i][1];
    }
    return 'STORE_SNAPSHOT_OTHER';
  }

  function dependencyErrors(deps) {
    var errors = [];
    REQUIRED_DEPENDENCIES.forEach(function (name) {
      if (!deps || !deps[name]) errors.push('dependencia_faltante:' + name);
    });
    REQUIRED_CONTRACTS.forEach(function (name) {
      if (!window.Orbit[name]) errors.push('contrato_faltante:' + name);
    });
    if (deps && deps.environmentProvider && typeof deps.environmentProvider.describePublicConfig !== 'function') errors.push('environment_provider_invalido');
    if (deps && deps.firebaseAdapter && typeof deps.firebaseAdapter.initializeFromEnvironment !== 'function') errors.push('firebase_adapter_invalido');
    if (deps && deps.authProvider && typeof deps.authProvider.waitForAuthenticatedUser !== 'function') errors.push('auth_provider_invalido');
    if (deps && deps.membershipProvider && typeof deps.membershipProvider.getByUid !== 'function') errors.push('membership_provider_invalido');
    return errors;
  }

  function normalizeMembership(input) {
    var owner = window.Orbit.membershipMultirolEffectiveP0;
    return owner && owner.normalize ? owner.normalize(input) : clone(input || {});
  }

  function deriveTenantFromMembership(membership) {
    var normalized = normalizeMembership(membership);
    var tenantId = text(normalized.tenantId);
    var paths = window.Orbit.tenantCanonicalPathsP0;
    var validation = paths && paths.validateTenantId ? paths.validateTenantId(tenantId) : { ok: false, errors: ['contrato_rutas_faltante'] };
    if (!validation.ok || !validation.tenantId) {
      var error = new Error('tenant_membership_invalido');
      error.code = 'TENANT_MEMBERSHIP_INVALID';
      error.details = validation.errors || [];
      throw error;
    }
    return validation.tenantId;
  }

  function validateMembershipForUser(membership, authUser) {
    var owner = window.Orbit.membershipMultirolEffectiveP0;
    var check = owner && owner.validate ? owner.validate(membership) : { ok: false, errors: ['contrato_membresia_faltante'] };
    var normalized = check.membership || normalizeMembership(membership);
    var errors = (check.errors || []).slice();
    var membershipEmail = text(normalized.email).toLowerCase();
    var authEmail = text(authUser && authUser.email).toLowerCase();
    if (text(normalized.uid) !== text(authUser && authUser.uid)) errors.push('membership_uid_no_coincide');
    if (membershipEmail && membershipEmail !== authEmail) errors.push('membership_email_no_coincide');
    if (text(normalized.status).toLowerCase() !== 'active') errors.push('membership_inactiva');
    if (!normalized.activeRole || normalized.roles.indexOf(normalized.activeRole) < 0) errors.push('membership_rol_activo_invalido');
    normalized.modulesVisible = owner && typeof owner.effectiveModules === 'function'
      ? owner.effectiveModules(normalized)
      : [];
    return { ok: errors.length === 0, membership: normalized, errors: unique(errors) };
  }

  function authProjection(authUser, membership) {
    return {
      uid: text(authUser && authUser.uid),
      email: text(authUser && authUser.email).toLowerCase(),
      nombre: text(membership.nombre || membership.displayName || membership.name || (authUser && authUser.displayName) || (authUser && authUser.email) || ''),
      displayName: text(membership.displayName || membership.nombre || membership.name || (authUser && authUser.displayName) || (authUser && authUser.email) || ''),
      emailVerified: authUser && authUser.emailVerified === true,
      tenantId: text(membership.tenantId),
      roles: (membership.roles || []).slice(),
      defaultRole: text(membership.defaultRole),
      activeRole: text(membership.activeRole),
      countries: (membership.countries || []).slice(),
      advisorId: text(membership.advisorId),
      teamId: text(membership.teamId),
      dataScopes: clone(membership.dataScopes || {}),
      modulesExtra: (membership.modulesExtra || []).slice(),
      modulesRestricted: (membership.modulesRestricted || []).slice(),
      modulesVisible: (membership.modulesVisible || []).slice(),
      productReadOnly: true
    };
  }

  function installAuthProjection(projection) {
    window.Orbit.auth = window.Orbit.auth || {};
    window.Orbit.auth.productUser = clone(projection);
    window.Orbit.auth.user = function () { return clone(window.Orbit.auth.productUser); };
  }

  function waitForStoreReady(store, timeoutMs) {
    var timeout = Number(timeoutMs) > 0 ? Number(timeoutMs) : DEFAULT_SNAPSHOT_TIMEOUT_MS;
    var startedAt = Date.now();
    return new Promise(function (resolve, reject) {
      function inspect() {
        var status = store && typeof store._productStatus === 'function' ? store._productStatus() : {};
        if (status.ready === true && status.status === 'ready-read-only') return resolve(status);
        if (status.status === 'snapshot-error' || status.status === 'attach-error' || status.status === 'blocked-tenant' || status.status === 'blocked-no-collections' || status.status === 'blocked-no-database') {
          return reject(new Error('product_store_blocked:' + text(status.status)));
        }
        if (Date.now() - startedAt >= timeout) return reject(new Error('product_store_readiness_timeout'));
        setTimeout(inspect, 100);
      }
      inspect();
    });
  }

  function buildPlan(input) {
    input = input || {};
    var errors = [];
    if (input.authorizedProductReadOnly !== true) errors.push('autorizacion_readonly_faltante');
    if (text(input.mode).toLowerCase() !== 'product') errors.push('modo_productivo_requerido');
    if (!Array.isArray(input.collections) || !input.collections.length) errors.push('colecciones_requeridas_faltantes');
    errors = errors.concat(dependencyErrors(input.dependencies || {}));
    return {
      ok: errors.length === 0,
      readyForExecution: errors.length === 0,
      version: VERSION,
      mode: 'product',
      tenantSource: TENANT_SOURCE,
      queryStringTenantAllowed: false,
      autoStart: false,
      writeAuthorized: false,
      runtimeAuthorized: input.runtimeAuthorized === true,
      collections: unique(input.collections),
      errors: unique(errors),
      steps: errors.length ? [] : [
        'describe_public_environment',
        'initialize_from_environment_provider',
        'wait_authenticated_user',
        'resolve_membership_by_uid',
        'derive_tenant_from_membership',
        'canonicalize_roles_and_scopes',
        'compile_tenant_scoped_queries',
        'create_product_readonly_store',
        'attach_allowed_snapshots',
        'wait_store_ready_read_only',
        'install_product_readonly_store',
        'emit_sanitized_readiness'
      ]
    };
  }

  async function start(deps, options) {
    options = options || {};
    var plan = buildPlan({
      authorizedProductReadOnly: options.authorizedProductReadOnly,
      mode: options.mode,
      collections: options.collections,
      dependencies: deps,
      runtimeAuthorized: options.runtimeAuthorized
    });
    var state = createState();
    var store = null;
    var snapshotsAttached = false;
    state.collections = plan.collections.slice();
    if (!plan.ok || options.runtimeAuthorized !== true) {
      state.errors = unique(plan.errors.concat(options.runtimeAuthorized === true ? [] : ['runtime_productivo_no_autorizado']));
      state.failurePhase = 'preflight';
      state.failureCode = 'BOOTSTRAP_PREFLIGHT_REJECTED';
      transition(state, 'blocked', { ready: false });
      return { ok: false, ready: false, plan: plan, status: sanitizeState(state), storeInstalled: false, snapshotsAttached: false, writeAuthorized: false };
    }

    try {
      transition(state, 'environment');
      var configInfo = await deps.environmentProvider.describePublicConfig();
      var firebaseContext = await deps.firebaseAdapter.initializeFromEnvironment(deps.environmentProvider);
      transition(state, 'authentication');
      var authUser = await deps.authProvider.waitForAuthenticatedUser(firebaseContext);
      transition(state, 'membership');
      var membershipRaw = await deps.membershipProvider.getByUid(text(authUser && authUser.uid), firebaseContext);
      var membershipCheck = validateMembershipForUser(membershipRaw, authUser);
      if (!membershipCheck.ok) throw new Error('membership_invalid:' + membershipCheck.errors.join('|'));
      var membership = membershipCheck.membership;
      if (options.protectedReadCandidate === true)
        membership = protectedStartupMembership(membership);
      var tenantId = deriveTenantFromMembership(membership);
      state.tenantId = tenantId;
      state.activeRole = membership.activeRole;
      state.assignedRoles = membership.roles.slice();
      state.countries = membership.countries.slice();

      transition(state, 'planning');
      if (options.protectedReadCandidate === true)
        await ensureProtectedAccessPolicy(membership);
      var accessPolicy = window.Orbit.tenantAccessPolicyProductP0;
      var queryPlanner = window.Orbit.productQueryPlannerP0.createPlanner(membership, { accessPolicy: accessPolicy });
      if(options.protectedReadCandidate===true){
        queryPlanner=function(collection){
          // Read-scoped roles are not frozen at bootstrap: regenerate constraints per role.
          var selected=text(membership.activeRole);
          try{var s=window.Orbit.session;if(s&&typeof s.rol==='function')selected=text(s.rol())||selected;}catch(_){}
          var norm=function(v){return text(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_');};
          if(!(membership.roles||[]).some(function(r){return norm(r)===norm(selected);}))
            return {ok:false,hardError:true,constraints:[],errors:['PROTECTED_ROLE_NOT_ASSIGNED']};
          var compiled=window.Orbit.productQueryPlannerP0.compile(collection,
            protectedRoleMembership(membership,selected),{accessPolicy:accessPolicy});
          return protectedReadRolePlan(collection,membership,selected,compiled,
            protectedAccessPolicy(membership));
        };
      }
      // A protected Preview must never pass Firestore references, query helpers
      // or snapshot callbacks to the product store. This is an explicit
      // transport boundary, not a best-effort preference inside attach().
      // Legacy direct-read dependencies remain available only to the existing
      // unprotected channel until the shared rules migration is certified.
      var storeDeps;
      if(options.protectedReadCandidate===true){
        if(typeof deps.protectedReadPage!=='function')throw new Error('PROTECTED_READ_PROVIDER_MISSING');
        storeDeps={protectedReadPage:deps.protectedReadPage};
      }else{
        storeDeps=typeof deps.firebaseAdapter.storeDependencies==='function'
          ?deps.firebaseAdapter.storeDependencies(firebaseContext)
          :{db:firebaseContext&&firebaseContext.db};
      }
      store = window.Orbit.createFirestoreProductReadOnlyStoreP0(storeDeps, {
        tenantId: tenantId,
        membership: membership,
        protectedReadCandidate: options.protectedReadCandidate===true,
        collections: plan.collections,
        queryPlanner: queryPlanner,
        paths: window.Orbit.tenantCanonicalPathsP0
      });
      var projection = authProjection(authUser, membership);
      var readiness = window.Orbit.backendProductReadinessP0.readiness({
        mode: 'product',
        tenantId: tenantId,
        firebaseConfigInfo: configInfo,
        authUser: authUser,
        membership: membership,
        store: store,
        storeMetadata: store._productStatus ? store._productStatus() : {},
        pathContractVersion: window.Orbit.tenantCanonicalPathsP0.VERSION,
        accessPolicyVersion: accessPolicy.VERSION
      });
      if (!readiness.ok) throw new Error('product_readiness_blocked:' + readiness.errors.join('|'));

      transition(state, 'attaching');
      snapshotsAttached = store._attachSnapshots() !== false;
      if (!snapshotsAttached) throw new Error('snapshots_no_adjuntos');
      transition(state, 'waiting-snapshots', { ready: false, errors: [] });
      await waitForStoreReady(store, options.snapshotTimeoutMs);

      transition(state, 'installing');
      window.Orbit.store = store;
      installAuthProjection(projection);
      transition(state, 'ready-read-only', { ready: true, errors: [] });
      return {
        ok: true,
        ready: true,
        plan: plan,
        readiness: readiness,
        status: sanitizeState(state),
        storeInstalled: true,
        snapshotsAttached: true,
        writeAuthorized: false
      };
    } catch (error) {
      if (store && typeof store._detachSnapshots === 'function') {
        try { store._detachSnapshots(); } catch (detachError) {}
      }
      state.failurePhase = state.phase;
      state.failureCode = safeFailureCode(error, state.phase);
      state.failureDetailCode = safeFailureDetail(error, store);
      state.errors = unique(state.errors.concat([String(error && (error.message || error) || error)]));
      transition(state, 'blocked', { ready: false });
      return { ok: false, ready: false, plan: plan, status: sanitizeState(state), storeInstalled: false, snapshotsAttached: false, writeAuthorized: false };
    }
  }

  window.Orbit.backendProductReadOnlyBootstrapP0 = Object.freeze({
    VERSION: VERSION,
    TENANT_SOURCE: TENANT_SOURCE,
    REQUIRED_DEPENDENCIES: REQUIRED_DEPENDENCIES,
    REQUIRED_CONTRACTS: REQUIRED_CONTRACTS,
    WRITE_AUTHORIZED: WRITE_AUTHORIZED,
    DEFAULT_SNAPSHOT_TIMEOUT_MS: DEFAULT_SNAPSHOT_TIMEOUT_MS,
    buildPlan: buildPlan,
    deriveTenantFromMembership: deriveTenantFromMembership,
    validateMembershipForUser: validateMembershipForUser,
    authProjection: authProjection,
    waitForStoreReady: waitForStoreReady,
    start: start,
    autoStart: false,
    queryStringTenantAllowed: false,
    noFallback: true,
    writesAuthorized: false
  });
})();
