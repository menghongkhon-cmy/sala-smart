/**
 * Hash-based Router for Sala Smart
 * Handles client-side navigation without page reloads
 */

class Router {
  constructor() {
    this.routes = new Map();
    this.currentRoute = null;
    this.beforeEachHooks = [];
    this.afterEachHooks = [];
    this.initialized = false;

    // Bind methods
    this.handleHashChange = this.handleHashChange.bind(this);
  }

  async init() {
    if (!this.initialized) {
      window.addEventListener('hashchange', this.handleHashChange);
      this.initialized = true;
    }

    await this.handleHashChange();
  }

  addRoute(path, handler) {
    this.routes.set(path, handler);
  }

  addBeforeEach(hook) {
    this.beforeEachHooks.push(hook);
  }

  addAfterEach(hook) {
    this.afterEachHooks.push(hook);
  }

  navigate(path) {
    window.location.hash = path;
  }

  getCurrentPath() {
    return window.location.hash.slice(1) || '/';
  }

  async handleHashChange() {
    const path = this.getCurrentPath();
    const [routePath, queryString] = path.split('?');
    const params = new URLSearchParams(queryString || '');

    // Find matching route
    let matchedRoute = null;
    let matchedHandler = null;
    let routeParams = {};

    for (const [route, handler] of this.routes) {
      const match = this.matchRoute(route, routePath);
      if (match) {
        matchedRoute = route;
        matchedHandler = handler;
        routeParams = match;
        break;
      }
    }

    // Run beforeEach hooks
    for (const hook of this.beforeEachHooks) {
      const result = await hook({ path: routePath, params: routeParams, query: params });
      if (result === false) {
        // Navigation cancelled
        return;
      }
      if (result && typeof result === 'string') {
        // Redirect
        this.navigate(result);
        return;
      }
    }

    if (matchedHandler) {
      try {
        this.currentRoute = { path: routePath, params: routeParams, query: params };
        await matchedHandler({ params: routeParams, query: params });

        // Run afterEach hooks
        for (const hook of this.afterEachHooks) {
          await hook(this.currentRoute);
        }
      } catch (error) {
        console.error('Route handler error:', error);
        // Could show error page
      }
    } else {
      // 404 - redirect to dashboard
      this.navigate('/dashboard');
    }
  }

  matchRoute(routePattern, path) {
    const patternParts = routePattern.split('/');
    const pathParts = path.split('/');

    if (patternParts.length !== pathParts.length) {
      return null;
    }

    const params = {};

    for (let i = 0; i < patternParts.length; i++) {
      const pattern = patternParts[i];
      const part = pathParts[i];

      if (pattern.startsWith(':')) {
        // Parameter
        params[pattern.slice(1)] = part;
      } else if (pattern !== part) {
        return null;
      }
    }

    return params;
  }

  // Generate URL with params
  url(path, params = {}) {
    let url = path;
    for (const [key, value] of Object.entries(params)) {
      url = url.replace(`:${key}`, encodeURIComponent(value));
    }
    return `#${url}`;
  }
}

// Export singleton
export const router = new Router();