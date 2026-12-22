# syntax=docker/dockerfile:1
# Backup image: restic (encrypted, deduplicated), rclone (FTPS targets), PostgreSQL 17 tools and
# a server for the restore test, OpenSSH client for SFTP. Scripts: infra/backup/.
# Build from the repository root:
#   docker build -f infra/docker/backup.Dockerfile -t billjack-backup:local .
ARG ALPINE_VERSION=3.25.1
# TODO(pin): append the @sha256 digest of alpine:3.25.1 (docker buildx imagetools inspect alpine:3.25.1);
# it could not be resolved offline. Dependabot then keeps tag and digest up to date.
FROM alpine:${ALPINE_VERSION}

# `apk upgrade`: security updates of the system packages that are newer than the base image.
# postgresql17-contrib: the extensions the schema uses (pg_trgm); the restore test restores the
# dump into a PostgreSQL of its own inside this container and needs them there.
RUN apk upgrade --no-cache \
 && apk add --no-cache bash coreutils findutils jq restic rclone \
      postgresql17 postgresql17-client postgresql17-contrib openssh-client-default \
 && addgroup -g 10001 billjack \
 && adduser -D -u 10001 -G billjack -H -s /sbin/nologin billjack \
 && install -d -o 10001 -g 10001 -m 0750 \
      /var/lib/billjack/files /var/lib/billjack/backup-status \
      /var/lib/billjack/backup-work /var/cache/restic

COPY infra/docker/secrets.sh /opt/billjack/secrets.sh
COPY infra/postgres/init/10-roles.sh /opt/billjack/roles/10-roles.sh
COPY infra/backup/ /opt/billjack/backup/

USER 10001:10001
WORKDIR /opt/billjack/backup
ENTRYPOINT []
CMD ["/opt/billjack/backup/scheduler.sh"]
