import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { PERMISSIONS_MODULE, PermissionRight } from "@mercurjs/types"
import jwt from "jsonwebtoken"

/**
 * An admin whose one role grants exactly `grant`, with a matching token.
 *
 * Admin roles are options of the permissions module (a project lists its roles
 * in its config), so a spec adds its role to the running resolver instead of
 * to a table. Which roles an admin holds is read from their auth identity, so
 * the helper stores the role id there, as a project's own role screen would.
 */
export const createRestrictedAdmin = async (
    container: MedusaContainer,
    email: string,
    grant: Record<string, PermissionRight>
) => {
    const userModule: any = container.resolve(Modules.USER)
    const user = await userModule.createUsers({
        email,
        first_name: "Restricted",
        last_name: "Admin",
    })

    const roleId = `role_test_${user.id}`
    const resolver: any = container.resolve(PERMISSIONS_MODULE)
    resolver.adminRoles_[roleId] = grant

    const authModule: any = container.resolve(Modules.AUTH)
    const authIdentity = await authModule.createAuthIdentities({
        provider_identities: [{ provider: "emailpass", entity_id: email }],
        app_metadata: { user_id: user.id, roles: [roleId] },
    })

    const { jwtSecret, jwtOptions } = container.resolve(
        ContainerRegistrationKeys.CONFIG_MODULE
    ).projectConfig.http
    const token = jwt.sign(
        {
            actor_id: user.id,
            actor_type: "user",
            auth_identity_id: authIdentity.id,
            app_metadata: authIdentity.app_metadata,
        },
        jwtSecret as string,
        { expiresIn: "1d", ...(jwtOptions ?? {}) }
    )

    return { headers: { authorization: `Bearer ${token}` } }
}
