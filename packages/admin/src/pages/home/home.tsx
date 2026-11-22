import { useEffect } from "react"
import { useNavigate } from "react-router-dom"
import { usePermissions } from "@mercurjs/dashboard-shared"

import { useLandingRoute } from "../../components/layout/main-layout/main-layout"

/**
 * Where an operator lands.
 *
 * This redirected to `/orders` unconditionally, which is the screen a
 * restricted admin is most likely to be refused — and the order list throws on
 * its own 403, so signing in showed an error page instead of the panel. The
 * destination is the first entry of their own sidebar they can open.
 */
export const Home = () => {
  const navigate = useNavigate()
  const { isLoading } = usePermissions()
  const landing = useLandingRoute()

  useEffect(() => {
    if (isLoading) {
      return
    }
    navigate(landing, { replace: true })
  }, [navigate, landing, isLoading])

  return <div />
}
