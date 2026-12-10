export const ROLES = {
  EMPLOYEE: "EMPLOYEE",
  STUDIO_ADMIN: "STUDIO_ADMIN",
  SYSTEM_ADMIN: "SYSTEM_ADMIN",
} as const;
export type RoleCode = (typeof ROLES)[keyof typeof ROLES];

export const PERMISSIONS = {
  BOOKING_CREATE: "booking:create",
  BOOKING_READ_OWN: "booking:read:own",
  BOOKING_MANAGE_OWN: "booking:manage:own",
  BOOKING_READ_ALL: "booking:read:all",
  BOOKING_MANAGE_ALL: "booking:manage:all",
  OFFER_MANAGE: "offer:manage",
  CALENDAR_CONFIGURE: "calendar:configure",
  USER_MANAGE: "user:manage",
  SYSTEM_CONFIGURE: "system:configure",
  AUDIT_READ: "audit:read",
} as const;
export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const employee: Permission[] = [PERMISSIONS.BOOKING_CREATE, PERMISSIONS.BOOKING_READ_OWN, PERMISSIONS.BOOKING_MANAGE_OWN];
const studioAdmin: Permission[] = [
  ...employee,
  PERMISSIONS.BOOKING_READ_ALL,
  PERMISSIONS.BOOKING_MANAGE_ALL,
  PERMISSIONS.OFFER_MANAGE,
  PERMISSIONS.CALENDAR_CONFIGURE,
];

/**
 * Rollen → Berechtigungen. Der Systemadministrator verwaltet Benutzer und Systemeinstellungen
 * und erhält zusätzlich alle Rechte des Studio-Teams (Stellvertretung).
 */
export const ROLE_PERMISSIONS: Record<RoleCode, Permission[]> = {
  EMPLOYEE: employee,
  STUDIO_ADMIN: studioAdmin,
  SYSTEM_ADMIN: [...studioAdmin, PERMISSIONS.USER_MANAGE, PERMISSIONS.SYSTEM_CONFIGURE, PERMISSIONS.AUDIT_READ],
};

export function hasPermission(role: string, permission: Permission) {
  return (ROLE_PERMISSIONS[role as RoleCode] ?? []).includes(permission);
}
