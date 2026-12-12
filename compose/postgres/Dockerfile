FROM postgres:17.6
RUN apt-get update && apt-get install -y dos2unix
RUN apt-get install -yq python3-pip python-dev-is-python3 build-essential
RUN apt-get update && apt-get install -yq cron openssh-client rsync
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
