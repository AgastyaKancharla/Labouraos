import 'reflect-metadata';
import { RequestMethod, Type } from '@nestjs/common';
import { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ROLES_METADATA_KEY } from '../common/rbac/roles.decorator';
import { PERMISSION_METADATA_KEY, RequiredPermission } from '../common/rbac/permissions.decorator';
import { PUBLIC_ROUTE_KEY } from '../common/rbac/public.decorator';

/** One route the application registers, as the role checks see it (for specs that reason about who may call what). */
export interface WalkedRoute {
  controller: string;
  handler: string;
  method: string;
  /** "GET /hr/overview" */
  label: string;
  /** The roles named by @RequireRoles (method first, else the controller); empty when the route names none. */
  roles: string[];
  permission: RequiredPermission | undefined;
  isPublic: boolean;
}

function moduleClass(entry: unknown): Type<unknown> | undefined {
  if (!entry) return undefined;
  if (typeof entry === 'function') return entry as Type<unknown>;
  if (typeof entry === 'object' && 'module' in (entry as Record<string, unknown>)) return (entry as { module: Type<unknown> }).module;
  return undefined;
}

export function collectControllers(root: Type<unknown>): Type<unknown>[] {
  const seen = new Set<unknown>();
  const controllers = new Set<Type<unknown>>();
  const visit = (entry: unknown) => {
    const cls = moduleClass(entry);
    if (!cls || seen.has(entry)) return;
    seen.add(entry);
    const imports: unknown[] = [
      ...((Reflect.getMetadata(MODULE_METADATA.IMPORTS, cls) as unknown[]) ?? []),
      ...(typeof entry === 'object' ? ((entry as { imports?: unknown[] }).imports ?? []) : []),
    ];
    const own: Type<unknown>[] = [
      ...((Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, cls) as Type<unknown>[]) ?? []),
      ...(typeof entry === 'object' ? ((entry as { controllers?: Type<unknown>[] }).controllers ?? []) : []),
    ];
    own.forEach((c) => controllers.add(c));
    imports.forEach(visit);
  };
  visit(root);
  return [...controllers];
}

export function walkRoutes(controller: Type<unknown>): WalkedRoute[] {
  const out: WalkedRoute[] = [];
  const classRoles = Reflect.getMetadata(ROLES_METADATA_KEY, controller) as unknown[] | undefined;
  const classPermission = Reflect.getMetadata(PERMISSION_METADATA_KEY, controller) as RequiredPermission | undefined;
  const base = (() => {
    const p = Reflect.getMetadata(PATH_METADATA, controller) as string | string[] | undefined;
    return Array.isArray(p) ? (p[0] ?? '') : (p ?? '');
  })();
  const proto = controller.prototype as Record<string, unknown>;
  const names = new Set<string>();
  for (let p: object | null = proto; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
    Object.getOwnPropertyNames(p).forEach((n) => names.add(n));
  }
  for (const name of names) {
    if (name === 'constructor') continue;
    const handler = proto[name];
    if (typeof handler !== 'function') continue;
    const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
    if (method === undefined) continue;
    const raw = Reflect.getMetadata(PATH_METADATA, handler) as string | string[] | undefined;
    const path = Array.isArray(raw) ? (raw[0] ?? '') : (raw ?? '');
    const methodRoles = Reflect.getMetadata(ROLES_METADATA_KEY, handler) as unknown[] | undefined;
    const roles = methodRoles ?? classRoles;
    out.push({
      controller: controller.name,
      handler: name,
      method: RequestMethod[method],
      label: `${RequestMethod[method]} /${[base, path].filter(Boolean).join('/')}`.replace(/\/+/g, '/'),
      roles: Array.isArray(roles) ? (roles as string[]) : [],
      permission: (Reflect.getMetadata(PERMISSION_METADATA_KEY, handler) ?? classPermission) as RequiredPermission | undefined,
      isPublic: Boolean(Reflect.getMetadata(PUBLIC_ROUTE_KEY, handler)),
    });
  }
  return out;
}
