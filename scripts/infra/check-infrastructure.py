"""CU-008 disposable-client checks. Pika is installed only in the test image."""

import logging
import re
import socket
import ssl
import sys
from pathlib import Path

import pika

logging.getLogger('pika').setLevel(logging.CRITICAL)
SECRETS = Path('/run/circleup-secrets')


def password(service):
    """Reject newline/BOM damage instead of silently changing credentials."""
    value = (SECRETS / f'{service}_password.txt').read_bytes()
    assert re.fullmatch(rb'[0-9a-f]{64}', value), f'{service}: invalid password file'
    return value.decode('ascii')


class RedisError(Exception):
    pass


class Redis:
    """Minimal RESP client keeps this test independent of an application SDK."""

    def __init__(self, authenticate=True):
        raw = socket.create_connection(('redis', 6379), timeout=8)
        self.socket = tls_context(client=None).wrap_socket(raw, server_hostname='redis')
        self.file = self.socket.makefile('rb')
        if authenticate:
            self.command('AUTH', 'circleup_bootstrap', password('redis'))

    def reply(self):
        kind, body = self.file.read(1), self.file.readline().removesuffix(b'\r\n')
        if kind == b'-':
            raise RedisError(body.decode())
        if kind == b'+':
            return body
        if kind == b':':
            return int(body)
        if kind == b'$':
            length = int(body)
            if length == -1:
                return None
            value = self.file.read(length)
            assert self.file.read(2) == b'\r\n'
            return value
        if kind == b'*':
            return [self.reply() for _ in range(int(body))]
        raise AssertionError('Unexpected Redis response')

    def command(self, *parts):
        values = [str(part).encode() for part in parts]
        self.socket.sendall(b'*%d\r\n' % len(values) + b''.join(
            b'$%d\r\n' % len(value) + value + b'\r\n' for value in values))
        return self.reply()

    def close(self):
        self.file.close()
        self.socket.close()


def redis_check(mode, token):
    key, stream = f'{token}:persistent', f'{token}:stream'
    client = Redis()
    try:
        if mode == 'redis':
            assert client.command('PING') == b'PONG'
            assert client.command('SET', key, 'cu008-value') == b'OK'
            assert client.command('GET', key) == b'cu008-value'
            assert client.command('DEL', key) == 1
            client.command('XADD', stream, '*', 'sample', 'cu008')
            assert len(client.command('XRANGE', stream, '-', '+')) == 1
            client.command('DEL', stream)
            # Disabled default user must not receive unauthenticated access.
            for args, expected in [(('PING',), 'NOAUTH'),
                                   (('AUTH', 'circleup_bootstrap', 'incorrect'), 'WRONGPASS')]:
                negative = Redis(authenticate=False)
                try:
                    try:
                        negative.command(*args)
                    except RedisError as exc:
                        assert expected in str(exc)
                    else:
                        raise AssertionError(f'Redis accepted {expected} negative case')
                finally:
                    negative.close()
            print('PASS: Redis over TLS: PING/SET/GET/DEL/Streams; unauthenticated and wrong-password rejection')
        elif mode == 'redis-seed':
            client.command('SET', key, 'cu008-persistent')
            # Wait for local AOF fsync before controlled recreation.
            assert client.command('WAITAOF', 1, 0, 5000)[0] == 1
            print('PASS: Redis persistence key seeded and fsynced')
        elif mode == 'redis-check':
            assert client.command('GET', key) == b'cu008-persistent'
            assert client.command('DEL', key) == 1
            print('PASS: Redis key survived recreation and was removed')
        elif mode == 'redis-cleanup':
            client.command('DEL', key, stream)
    finally:
        client.close()


def tls_context(trusted=True, client='client'):
    # create_default_context retains CERT_REQUIRED and hostname verification.
    context = ssl.create_default_context(cafile=str(SECRETS / 'ca.crt') if trusted else None)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    if client:
        context.load_cert_chain(SECRETS / f'{client}.crt', SECRETS / f'{client}.key')
    return context


def rabbit_connection(secret=None, user='circleup_bootstrap'):
    return pika.BlockingConnection(pika.ConnectionParameters(
        host='rabbitmq', port=5671, virtual_host='circleup',
        credentials=pika.PlainCredentials(user, secret or password('rabbitmq')),
        ssl_options=pika.SSLOptions(tls_context(), 'rabbitmq'),
        connection_attempts=1, socket_timeout=8, stack_timeout=15, heartbeat=15))


def rabbit_check(mode, token):
    queue = f'{token}_persistent'
    if mode == 'rabbit':
        for client in [None, 'untrusted']:
            try:
                with socket.create_connection(('rabbitmq', 5671), timeout=8) as raw:
                    with tls_context(client=client).wrap_socket(raw, server_hostname='rabbitmq') as secured:
                        secured.sendall(b'AMQP\x00\x00\x09\x01')
                        response = secured.recv(32)
                        assert not response, 'RabbitMQ accepted a missing/untrusted client certificate'
            except (ssl.SSLError, ConnectionResetError):
                pass
            print('PASS: RabbitMQ missing client certificate rejected' if client is None
                  else 'PASS: RabbitMQ untrusted client certificate rejected')
        for trusted, hostname in [(False, 'rabbitmq'), (True, 'wrong-host.invalid')]:
            try:
                with socket.create_connection(('rabbitmq', 5671), timeout=8) as raw:
                    with tls_context(trusted).wrap_socket(raw, server_hostname=hostname):
                        pass
            except ssl.SSLCertVerificationError:
                pass
            else:
                raise AssertionError('RabbitMQ accepted untrusted certificate or wrong hostname')
        for user, secret in [('circleup_bootstrap', 'incorrect'), ('guest', 'guest')]:
            try:
                connection = rabbit_connection(secret, user)
            except pika.exceptions.ProbableAuthenticationError:
                pass
            else:
                connection.close()
                raise AssertionError('RabbitMQ accepted invalid/default credentials')
        # Image EXPOSE metadata is not a listener. Check actual socket access.
        for port in [5672, 15672, 15692, 4369, 25672]:
            try:
                connection = socket.create_connection(('rabbitmq', port), timeout=3)
            except OSError:
                continue
            connection.close()
            raise AssertionError(f'Unnecessary RabbitMQ listener reachable: {port}')

    connection = rabbit_connection()
    try:
        channel = connection.channel()
        if mode in ('rabbit', 'rabbit-seed'):
            channel.queue_declare(queue=queue, durable=True)
            channel.confirm_delivery()
            channel.basic_publish('', queue, b'cu008-persistent', mandatory=True,
                                  properties=pika.BasicProperties(delivery_mode=2))
        if mode in ('rabbit', 'rabbit-check'):
            method, properties, body = channel.basic_get(queue, auto_ack=False)
            assert method and body == b'cu008-persistent' and properties.delivery_mode == 2
            channel.basic_ack(method.delivery_tag)
            channel.queue_delete(queue)
            print('PASS: RabbitMQ CA-verified mutual TLS, password authentication, durable publish/consume and queue cleanup'
                  if mode == 'rabbit' else 'PASS: RabbitMQ persistent message survived recreation and was removed')
        if mode == 'rabbit-seed':
            print('PASS: RabbitMQ durable queue and publisher-confirmed persistent message seeded')
        if mode == 'rabbit-cleanup':
            channel.queue_delete(queue)
    finally:
        connection.close()


def deny_network(endpoints):
    # Test both service DNS and actual IPs; DNS failure alone is not isolation proof.
    for host, port in endpoints:
        try:
            connection = socket.create_connection((host, int(port)), timeout=3)
        except OSError:
            continue
        connection.close()
        raise AssertionError(f'Unauthorized network reached {host}:{port}')
    print('PASS: unauthorized bridge cannot reach service DNS names or direct container IPs')


if __name__ == '__main__':
    try:
        mode, token = sys.argv[1:3]
        assert re.fullmatch(r'cu008_[a-z0-9_]+', token), 'Use a dedicated CU-008 test resource prefix'
        if mode.startswith('redis'):
            redis_check(mode, token)
        elif mode.startswith('rabbit'):
            rabbit_check(mode, token)
        elif mode == 'network-deny':
            deny_network([item.rsplit(':', 1) for item in sys.argv[3:]])
        else:
            raise ValueError('Unknown validation mode')
    except Exception as exc:
        # Preserve useful failure details while redacting file-based credentials.
        message = str(exc)
        for service in ['postgres', 'redis', 'rabbitmq']:
            target = SECRETS / f'{service}_password.txt'
            if target.exists():
                message = message.replace(target.read_text(), '[REDACTED]')
        print(f'FAIL: {type(exc).__name__}: {message}', file=sys.stderr)
        sys.exit(1)
