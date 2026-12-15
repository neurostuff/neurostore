FROM postgres:17.6
# One layer: a cached `apt-get update` goes stale and its package URLs 404.
RUN apt-get update \
    && apt-get install -yq dos2unix python3-pip python-dev-is-python3 build-essential cron openssh-client rsync \
    && rm -rf /var/lib/apt/lists/*
RUN pip3 install --break-system-packages awscli
COPY backup /home
RUN chmod +x /home/backup.sh /home/s3-autodelete.sh /home/build-reduced-dev-backup.sh
RUN crontab /home/backup.txt
RUN dos2unix /home/backup.sh
RUN dos2unix /home/s3-autodelete.sh
RUN dos2unix /home/build-reduced-dev-backup.sh
COPY resolve-app-db.sh /usr/local/bin/resolve-app-db.sh
RUN chmod +x /usr/local/bin/resolve-app-db.sh
COPY docker-entrypoint-cron.sh /usr/local/bin/docker-entrypoint-cron.sh
RUN chmod +x /usr/local/bin/docker-entrypoint-cron.sh

COPY postgresql.conf /etc/postgresql/postgresql.conf
COPY pg_stat_statements.sql /docker-entrypoint-initdb.d/

ENTRYPOINT ["/usr/local/bin/docker-entrypoint-cron.sh"]
CMD ["postgres"]
