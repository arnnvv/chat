import { PROVIDER } from "./constants";
import { db } from "./db";
import { toUser, type User, type UserRow } from "./db/rows";

type Provider = (typeof PROVIDER)[keyof typeof PROVIDER];

type Profile = {
  providerId: string;
  email: string;
  username: string;
  picture: string;
};

async function upsertUser(provider: Provider, profile: Profile): Promise<User> {
  const googleId = provider === "google" ? profile.providerId : null;
  const githubId = provider === "github" ? profile.providerId : null;

  // The other id is null, which equals nothing.
  const [userByProviderId] = await db<UserRow>`
    SELECT * FROM chat_users
    WHERE google_id = ${googleId} OR github_id = ${githubId}
    LIMIT 1
  `;

  if (userByProviderId) {
    if (userByProviderId.picture !== profile.picture) {
      const [updatedUser] = await db<UserRow>`
        UPDATE chat_users SET picture = ${profile.picture}
        WHERE id = ${userByProviderId.id}
        RETURNING *
      `;
      return toUser(updatedUser);
    }
    return toUser(userByProviderId);
  }

  const [linkedUser] = await db<UserRow>`
    UPDATE chat_users SET
      google_id = COALESCE(${googleId}, google_id),
      github_id = COALESCE(${githubId}, github_id),
      picture = ${profile.picture}
    WHERE email = ${profile.email}
    RETURNING *
  `;

  if (linkedUser) {
    return toUser(linkedUser);
  }

  const [newUser] = await db<UserRow>`
    INSERT INTO chat_users (username, email, google_id, github_id, verified, picture)
    VALUES (
      ${`${provider}-${profile.username}`},
      ${profile.email},
      ${googleId},
      ${githubId},
      true,
      ${profile.picture}
    )
    RETURNING *
  `;

  return toUser(newUser);
}

export async function upsertUserFromGoogleProfile(
  googleId: string,
  email: string,
  name: string,
  picture: string,
): Promise<User> {
  try {
    const username = name.split(" ")[0] || "user";
    return await upsertUser(PROVIDER.GOOGLE, {
      providerId: googleId,
      email,
      username,
      picture,
    });
  } catch (error) {
    console.error(`Error in upsertUserFromGoogleProfile: ${error}`);
    throw new Error("Could not create or update user profile from Google.");
  }
}

export async function upsertUserFromGitHubProfile(
  githubId: string,
  email: string,
  name: string,
  picture: string,
): Promise<User> {
  try {
    return await upsertUser(PROVIDER.GITHUB, {
      providerId: githubId,
      email,
      username: name,
      picture,
    });
  } catch (error) {
    console.error(`Error in upsertUserFromGitHubProfile: ${error}`);
    throw new Error("Could not create or update user profile from GitHub.");
  }
}
