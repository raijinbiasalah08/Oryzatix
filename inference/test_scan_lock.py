"""The scan lock must queue scans but never make one fail."""
import os
import sys
import types
import unittest
from unittest import mock

import predict_scan


class ScanLockTests(unittest.TestCase):
    def setUp(self):
        self.locked = []
        fake = types.SimpleNamespace(LOCK_EX=2, flock=lambda fd, op: self.locked.append(fd))
        patcher = mock.patch.dict(sys.modules, {'fcntl': fake})
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_an_unopenable_lock_file_still_lets_the_scan_run(self):
        # A lock file left by another account (for example root) that this account cannot open.
        with mock.patch.object(predict_scan.os, 'open', side_effect=PermissionError('denied')):
            with predict_scan.one_scan_at_a_time():
                ran = True
        self.assertTrue(ran)
        self.assertEqual(self.locked, [])

    def test_the_lock_is_shared_by_every_account_and_released(self):
        modes, closed = [], []
        with mock.patch.object(predict_scan.os, 'open', return_value=7) as opened, \
                mock.patch.object(predict_scan.os, 'fchmod', create=True, side_effect=lambda fd, m: modes.append(m)), \
                mock.patch.object(predict_scan.os, 'close', side_effect=closed.append):
            with predict_scan.one_scan_at_a_time():
                self.assertEqual(self.locked, [7])
        self.assertEqual(opened.call_args.args[2], 0o666)
        self.assertEqual((modes, closed), ([0o666], [7]))

    def test_a_lock_file_owned_by_another_account_is_still_used(self):
        with mock.patch.object(predict_scan.os, 'open', return_value=7), \
                mock.patch.object(predict_scan.os, 'fchmod', create=True, side_effect=PermissionError('not owner')), \
                mock.patch.object(predict_scan.os, 'close'):
            with predict_scan.one_scan_at_a_time():
                pass
        self.assertEqual(self.locked, [7])


if __name__ == '__main__':
    unittest.main()
