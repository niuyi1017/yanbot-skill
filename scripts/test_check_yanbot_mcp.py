import io
import json
import time
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

import check_yanbot_mcp as check


class CheckTests(unittest.TestCase):
    @patch('urllib.request.build_opener')
    def test_challenge_is_not_ready(self, build):
        opener = build.return_value
        opener.open.side_effect = HTTPError(check.YANBOT_URL, 401, '', {
            'WWW-Authenticate': 'Bearer resource_metadata="https://api.yanbot.tech/.well-known/oauth-protected-resource/mcp"',
        }, io.BytesIO())
        self.assertEqual(check.check_connectivity(), 'waiting')
        opener.open.side_effect = URLError('offline')
        self.assertEqual(check.check_connectivity(), 'unreachable')

    @patch('urllib.request.build_opener')
    def test_receipt_must_be_recent(self, build):
        for level in ['queried', 'listed', 'unknown']:
            data = {'level': level, 'at': int(time.time() * 1000)}
            build.return_value.open.return_value = io.BytesIO(json.dumps(data).encode())
            self.assertEqual(check.dashboard_receipt(3000), level)
        build.return_value.open.return_value = io.BytesIO(b'{"level":"queried","at":1}')
        self.assertEqual(check.dashboard_receipt(3000), 'unknown')

    @patch('check_yanbot_mcp.get_platform_configs', return_value=[])
    @patch('check_yanbot_mcp.check_connectivity', return_value='waiting')
    @patch('check_yanbot_mcp.dashboard_receipt')
    def test_exit_codes(self, receipt, *_):
        with patch('sys.argv', ['check']), patch('sys.stdout', io.StringIO()):
            self.assertEqual(check.main(), 1)
        with patch('sys.argv', ['check', '--dashboard-port', '3000']), patch('sys.stdout', io.StringIO()):
            for level, code in [('unknown', 2), ('listed', 3), ('queried', 0)]:
                receipt.return_value = level
                self.assertEqual(check.main(), code)


if __name__ == '__main__':
    unittest.main()
