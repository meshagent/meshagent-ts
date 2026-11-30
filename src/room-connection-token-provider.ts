import type { RoomConnectionInfo } from "./meshagent-client.js";
import { RoomException } from "./requirement.js";

/** Use the initial authorization once, then reauthorize every reconnect.
 * The issuer must use a live account/session or another authorized credential.
 */
export function roomConnectionTokenProvider(
  initialConnection: RoomConnectionInfo,
  authorization: () => Promise<RoomConnectionInfo>,
): () => Promise<string> {
  const { projectId, roomName, roomUrl } = initialConnection;
  let initial: RoomConnectionInfo | undefined = initialConnection;
  return async () => {
    const first = initial;
    initial = undefined;
    const connection = first ?? await authorization();
    if (connection.projectId !== projectId || connection.roomName !== roomName || connection.roomUrl !== roomUrl) {
      throw new RoomException("Room authorization target changed; create a new room connection.", 400);
    }
    if (!connection.jwt.trim()) {
      throw new RoomException("Room authorization returned an empty token.", 401);
    }
    return connection.jwt;
  };
}
