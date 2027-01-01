# GitHub Container Registry and Kubernetes

## Publish

Push the project root, including `.github/workflows/container.yml`, to GitHub with Actions enabled. Pushes to `main`, pushes of any Git tag, and manual runs from Actions → Publish container build the Dockerfile for Linux AMD64. GitHub supplies the workflow's `GITHUB_TOKEN` with package write access. No application credentials are needed. If a package already exists at the target name, grant this repository write access under the package's Manage Actions access settings.

The image path is `ghcr.io/<owner>/<repository>` in lowercase. Every build publishes `sha-<full-commit-sha>`. Builds from `main` also publish `latest`. A tag such as `v1.2.3` also publishes `v1.2.3`. Git tags named `latest`, starting with `sha-` or `git-`, or incompatible with Docker tag syntax use `git-<first 16 hex digits of the tag name’s SHA-256>` instead. The workflow logs this name. Each run checks for a newer base image and disables layer caching. Rebuilding a commit can change its image, so pin the digest in production. Publishing an image does not update the cluster.

## Configure

Use one namespace for the resources below. Edit `deploy/kubernetes.yaml` to set the image and the HTTPS address members use. Set up TLS at your Ingress or Gateway. The included Service is internal and listens on port 80.

For a private image, provide a registry pull secret named `ghcr-pull` in that namespace and uncomment `imagePullSecrets`. Use your cluster's registry credential integration or a GitHub classic personal access token with read:packages and access to the package. Keep these credentials separate from application settings.

The ConfigMap supplies non-sensitive settings. Create a separate Secret using your secret manager or a local, untracked file named `.env.k8s`. For SQLite the file only needs this line.

```dotenv
DATABASE_URL=file:/app/data/brickshare.db
```

- **SQLite** uses the 5 GiB claim. Use a default StorageClass that supports SQLite file locking and writable volumes for group 1000. Back up the database before upgrades.
- **PostgreSQL or MySQL** requires setting DATABASE_PROVIDER to `postgresql` or `mysql` in the ConfigMap and DATABASE_URL to the corresponding connection URI in the Secret. Create the database first. You can omit the PVC, volume and volume mount for these providers. Changing the URI does not migrate data. See the database transfer instructions in the main README.
- **Email** requires APP_URL, SMTP_HOST, SMTP_PORT and SMTP_FROM in the ConfigMap plus SMTP_USER and SMTP_PASS in the Secret for authenticated SMTP. Use raw values without surrounding quotes in the kubectl env file.
- **Cookies** use SECURE_COOKIE=1 for HTTPS. Leave BRICK_DEMO unset. Never commit credentials or put them in NEXT_PUBLIC variables.

## Deploy

```sh
kubectl create secret generic brickshare-secrets --from-env-file=.env.k8s --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f deploy/kubernetes.yaml
kubectl rollout status deployment/brickshare
kubectl port-forward service/brickshare 3000:80
```

Register the first administrator at http://localhost:3000 before allowing other visitors. Then route HTTPS traffic to the Service. Keep one replica with Recreate to avoid concurrent SQLite writers and overlapping startup migrations. Changes briefly interrupt service.

### Database upgrades

Back up the database before deploying a new image. The container runs migrations and seeds missing catalogue entries through the npm prestart hook before accepting traffic. A failed migration prevents startup. Check the pod logs for the error. After rollout, verify the schema with:

```sh
kubectl exec deployment/brickshare -- npm run db:status
```

For a separate migration job, use the new image with the same configuration, secrets and database volume. Stop the old writer first, run `npm run db:migrate` and wait for success before starting the new pod. See the [migration commands and rollback guidance](../README.md#database-migrations).

## Update runtime configuration

Repeat the Secret and manifest apply commands after editing values. Environment variables are loaded when the pod starts. Replace the pod after changes to the ConfigMap or Secret without rebuilding the image.

```sh
kubectl rollout restart deployment/brickshare
kubectl rollout status deployment/brickshare
```
